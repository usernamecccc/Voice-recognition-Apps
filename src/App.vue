<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

use([CanvasRenderer, GridComponent, TooltipComponent, LegendComponent, BarChart, LineChart])

const stopWords = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'if',
  'then',
  'because',
  'so',
  'at',
  'by',
  'for',
  'with',
  'about',
  'against',
  'between',
  'into',
  'through',
  'during',
  'before',
  'after',
  'to',
  'from',
  'in',
  'out',
  'on',
  'off',
  'over',
  'under',
  'is',
  'am',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'of',
  'as',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'my',
  'your',
  'our',
  'their',
  'i',
  'you',
  'we',
  'they',
  'he',
  'she',
  'them',
  'me',
  'us',
])

const fillerWords = ['um', 'uh', 'like', 'you know', 'actually', 'basically']

type IflytekAuthResponse = {
  ok: boolean
  appId?: string
  wsUrl?: string
  message?: string
}

type IflytekAuthSuccess = {
  appId: string
  wsUrl: string
}

type IflytekResultPayload = {
  code?: number
  message?: string
  data?: {
    status?: number
    result?: {
      ls?: boolean
      ws?: Array<{
        cw?: Array<{ w?: string }>
      }>
    }
  }
}

type SegmentMetrics = {
  index: number
  durationSeconds: number
  wordCount: number
  wpm: number
  preview: string
}

const draftTranscript = ref('')
const interimSegment = ref('')
const submittedTranscript = ref('')
const isRecording = ref(false)
const isProcessingSegment = ref(false)
const isSpacePressed = ref(false)
const recordingSeconds = ref(0)
const draftDurationSeconds = ref(0)
const submittedDurationSeconds = ref(0)
const language = ref<'zh_cn' | 'en_us'>('zh_cn')
const appId = ref('')
const recognitionEngine = ref('iFlytek WebSocket IAT (push-to-talk)')
const lastRecognitionError = ref('')
const lastIflytekCode = ref<number | null>(null)
const segmentCount = ref(0)
const segmentMetricsList = ref<SegmentMetrics[]>([])

let wsClient: WebSocket | null = null
let transcribeRunId = 0
let durationTimerId: number | null = null
let audioContext: AudioContext | null = null
let mediaStream: MediaStream | null = null
let sourceNode: MediaStreamAudioSourceNode | null = null
let processorNode: ScriptProcessorNode | null = null
const pcmFrameQueue: string[] = []
let pcmRemainder: number[] = []
const PCM_FRAME_SIZE = 640

const fullTranscript = computed(() => {
  const live = `${draftTranscript.value} ${interimSegment.value}`.trim()
  return live
})
const analysisTranscript = computed(() => submittedTranscript.value.trim())

function extractTokens(text: string): string[] {
  const englishTokens = text.toLowerCase().match(/[a-z0-9']+/g) ?? []
  const cjkTokens = text.match(/[\u4e00-\u9fff]/g) ?? []
  return [...englishTokens, ...cjkTokens]
}

const cleanWords = computed(() => {
  return extractTokens(analysisTranscript.value)
})

const contentWords = computed(() => cleanWords.value.filter((word) => !stopWords.has(word)))
const wordCount = computed(() => cleanWords.value.length)

const wordsPerMinute = computed(() => {
  const minutes = submittedDurationSeconds.value / 60
  if (minutes <= 0) return 0
  return Number((wordCount.value / minutes).toFixed(1))
})

const keywordStats = computed(() => {
  const counter = new Map<string, number>()
  for (const word of contentWords.value) {
    counter.set(word, (counter.get(word) ?? 0) + 1)
  }
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
})

const fillerStats = computed(() => {
  const text = analysisTranscript.value.toLowerCase()
  const stats = new Map<string, number>()
  for (const item of fillerWords) {
    const pattern = new RegExp(`\\b${item}\\b`, 'g')
    const matches = text.match(pattern)
    stats.set(item, matches?.length ?? 0)
  }
  return stats
})

const totalFillerCount = computed(() =>
  [...fillerStats.value.values()].reduce((sum, value) => sum + value, 0),
)

const summary = computed(() => {
  if (!analysisTranscript.value) return 'Submit transcript to generate summary.'
  const sentenceMatches = analysisTranscript.value.match(/[^.!?]+[.!?]?/g) ?? []
  const leadSentence = sentenceMatches[0]?.trim() ?? ''
  const keyTopics = keywordStats.value.slice(0, 3).map(([word]) => word)
  const focus = keyTopics.length > 0 ? keyTopics.join(', ') : 'general ideas'
  return `${leadSentence || 'This recording contains spoken content.'} Main topics: ${focus}.`
})

const keywordChartOption = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: {
    type: 'category',
    data: keywordStats.value.map(([word]) => word),
    axisLabel: { rotate: 20 },
  },
  yAxis: { type: 'value' },
  series: [
    {
      type: 'bar',
      data: keywordStats.value.map(([, count]) => count),
      itemStyle: { color: '#409EFF' },
    },
  ],
}))

const segmentWpmChartOption = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: {
    data: ['Segment WPM', 'Target Range'],
  },
  xAxis: {
    type: 'category',
    data: segmentMetricsList.value.map((item) => `S${item.index}`),
  },
  yAxis: { type: 'value', name: 'WPM' },
  series: [
    {
      name: 'Segment WPM',
      type: 'line',
      smooth: true,
      data: segmentMetricsList.value.map((item) => item.wpm),
      itemStyle: { color: '#67C23A' },
      areaStyle: { opacity: 0.15 },
      markArea: {
        silent: true,
        itemStyle: {
          color: 'rgba(64, 158, 255, 0.12)',
        },
        data: [[{ yAxis: 100, name: 'Target Range' }, { yAxis: 160 }]],
      },
    },
  ],
}))

const averageSegmentWpm = computed(() => {
  if (segmentMetricsList.value.length === 0) return 0
  const sum = segmentMetricsList.value.reduce((acc, item) => acc + item.wpm, 0)
  return Number((sum / segmentMetricsList.value.length).toFixed(1))
})

const maxSegmentWpm = computed(() => {
  if (segmentMetricsList.value.length === 0) return 0
  return Math.max(...segmentMetricsList.value.map((item) => item.wpm))
})

const minSegmentWpm = computed(() => {
  if (segmentMetricsList.value.length === 0) return 0
  return Math.min(...segmentMetricsList.value.map((item) => item.wpm))
})

const pacingFeedback = computed(() => {
  if (segmentMetricsList.value.length === 0) {
    return 'Record and submit segments to generate pacing feedback.'
  }
  const avg = averageSegmentWpm.value
  if (avg < 100) return 'Pacing is relatively slow. Try speaking a little faster.'
  if (avg <= 160) return 'Pacing is in a comfortable range for most listeners.'
  return 'Pacing is fast. Consider slowing down for better clarity.'
})

const statusLabel = computed(() => {
  if (isRecording.value) return 'Recording'
  if (isProcessingSegment.value) return 'Processing'
  return 'Idle'
})

const canStart = computed(() => !isRecording.value && !isProcessingSegment.value)
const canSubmit = computed(() => draftTranscript.value.trim().length > 0)

function blurActiveElement() {
  const active = document.activeElement
  if (active instanceof HTMLElement) {
    active.blur()
  }
}

function preserveScrollPosition() {
  const top = window.scrollY
  const left = window.scrollX
  requestAnimationFrame(() => {
    window.scrollTo(left, top)
  })
  window.setTimeout(() => {
    window.scrollTo(left, top)
  }, 50)
}

function onDraftFocus(event: FocusEvent) {
  const target = event.target
  if (target instanceof HTMLElement) {
    target.blur()
  }
  preserveScrollPosition()
}

function appendDraftSegment(segmentText: string) {
  const text = segmentText.trim()
  if (!text) return
  const lastLine = draftTranscript.value.split('\n').at(-1)?.trim() ?? ''
  if (lastLine === text) return
  draftTranscript.value = draftTranscript.value ? `${draftTranscript.value}\n${text}` : text
}

function extractResultText(payload: IflytekResultPayload): string {
  const ws = payload.data?.result?.ws ?? []
  return ws
    .map((item) => item.cw?.map((word) => word.w ?? '').join('') ?? '')
    .join('')
    .trim()
}

function downsampleBuffer(input: Float32Array, inputRate: number, outputRate: number): Float32Array {
  if (outputRate >= inputRate) {
    return input
  }
  const rate = inputRate / outputRate
  const newLength = Math.round(input.length / rate)
  const result = new Float32Array(newLength)
  let offsetInput = 0
  for (let i = 0; i < newLength; i += 1) {
    const nextOffsetInput = Math.round((i + 1) * rate)
    let accum = 0
    let count = 0
    for (let j = offsetInput; j < nextOffsetInput && j < input.length; j += 1) {
      accum += input[j]
      count += 1
    }
    result[i] = count > 0 ? accum / count : 0
    offsetInput = nextOffsetInput
  }
  return result
}

function floatTo16BitPCM(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length)
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]))
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}

function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer)
  let binary = ''
  for (const item of bytes) {
    binary += String.fromCharCode(item)
  }
  return btoa(binary)
}

function closeAudioPipeline() {
  processorNode?.disconnect()
  sourceNode?.disconnect()
  processorNode = null
  sourceNode = null

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop())
    mediaStream = null
  }

  if (audioContext) {
    audioContext.close()
    audioContext = null
  }
}

function clearDurationTimer() {
  if (durationTimerId === null) return
  window.clearInterval(durationTimerId)
  durationTimerId = null
}

async function initAudioPipeline() {
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  audioContext = new window.AudioContext()
  sourceNode = audioContext.createMediaStreamSource(mediaStream)
  processorNode = audioContext.createScriptProcessor(4096, 1, 1)

  processorNode.onaudioprocess = (event) => {
    if (!isRecording.value) return
    const input = event.inputBuffer.getChannelData(0)
    const downsampled = downsampleBuffer(input, audioContext!.sampleRate, 16000)
    const pcm = floatTo16BitPCM(downsampled)

    const merged = pcmRemainder.concat(Array.from(pcm))
    let offset = 0
    while (offset + PCM_FRAME_SIZE <= merged.length) {
      const frame = new Int16Array(merged.slice(offset, offset + PCM_FRAME_SIZE))
      pcmFrameQueue.push(pcmToBase64(frame))
      offset += PCM_FRAME_SIZE
    }
    pcmRemainder = merged.slice(offset)
  }

  sourceNode.connect(processorNode)
  processorNode.connect(audioContext.destination)
}

async function getIflytekAuth(): Promise<IflytekAuthSuccess> {
  const response = await fetch('/api/iflytek/auth')
  const payload = (await response.json()) as IflytekAuthResponse
  if (!response.ok || !payload.ok || !payload.wsUrl || !payload.appId) {
    throw new Error(payload.message ?? 'Unable to fetch iFlytek auth info.')
  }
  appId.value = payload.appId
  return {
    appId: payload.appId,
    wsUrl: payload.wsUrl,
  }
}

async function startSegment() {
  if (isRecording.value || isProcessingSegment.value) return

  try {
    blurActiveElement()
    preserveScrollPosition()
    lastRecognitionError.value = ''
    lastIflytekCode.value = null
    interimSegment.value = ''
    recordingSeconds.value = 0
    pcmFrameQueue.length = 0
    pcmRemainder = []
    await initAudioPipeline()
    isRecording.value = true
    isProcessingSegment.value = false
    durationTimerId = window.setInterval(() => {
      recordingSeconds.value += 1
    }, 1000)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start iFlytek recognition.'
    lastRecognitionError.value = message
    ElMessage.error(message)
    isRecording.value = false
    isProcessingSegment.value = false
    clearDurationTimer()
    closeAudioPipeline()
    pcmFrameQueue.length = 0
    pcmRemainder = []
  }
}

async function transcribeCapturedFrames(frames: string[], runId: number): Promise<string> {
  if (frames.length === 0) return ''
  const auth = await getIflytekAuth()
  return new Promise((resolve, reject) => {
    let latestText = ''
    let finalized = false
    let sendIndex = 0

    const finish = (text: string, error?: Error) => {
      if (finalized) return
      finalized = true
      window.clearInterval(sendTimer)
      window.clearTimeout(timeoutTimer)
      const ws = wsClient
      wsClient = null
      try {
        ws?.close()
      } catch {
        // ignore close issues
      }
      if (error) {
        reject(error)
      } else {
        resolve(text.trim())
      }
    }

    wsClient = new WebSocket(auth.wsUrl)
    const sendTimer = window.setInterval(() => {
      if (!wsClient || wsClient.readyState !== WebSocket.OPEN) return
      if (sendIndex >= frames.length) return

      if (sendIndex === 0) {
        wsClient.send(
          JSON.stringify({
            common: { app_id: appId.value },
            business: {
              domain: 'iat',
              language: language.value,
              accent: 'mandarin',
            },
            data: {
              status: 0,
              format: 'audio/L16;rate=16000',
              encoding: 'raw',
              audio: frames[sendIndex],
            },
          }),
        )
      } else {
        const isLast = sendIndex === frames.length - 1
        wsClient.send(
          JSON.stringify({
            data: {
              status: isLast ? 2 : 1,
              format: 'audio/L16;rate=16000',
              encoding: 'raw',
              audio: frames[sendIndex],
            },
          }),
        )
      }
      sendIndex += 1
      if (sendIndex >= frames.length) {
        window.clearInterval(sendTimer)
      }
    }, 25)

    const timeoutTimer = window.setTimeout(() => {
      finish(latestText)
    }, 15000)

    wsClient.onmessage = (event) => {
      if (runId !== transcribeRunId) {
        finish('')
        return
      }
      const payload = JSON.parse(event.data) as IflytekResultPayload
      lastIflytekCode.value = payload.code ?? null
      if ((payload.code ?? 0) !== 0) {
        const message = payload.message ?? `error code ${payload.code}`
        finish('', new Error(`iFlytek error (${payload.code ?? 'unknown'}): ${message}`))
        return
      }
      const text = extractResultText(payload)
      if (text) {
        latestText = text
        interimSegment.value = text
      }
      if (payload.data?.status === 2 || payload.data?.result?.ls) {
        finish(latestText)
      }
    }

    wsClient.onerror = () => {
      finish('', new Error('WebSocket connection failed.'))
    }

    wsClient.onclose = () => {
      if (!finalized) {
        finish(latestText)
      }
    }
  })
}

function stopSegment() {
  if (!isRecording.value && !isProcessingSegment.value) return
  blurActiveElement()
  preserveScrollPosition()

  if (!isRecording.value && isProcessingSegment.value) {
    transcribeRunId += 1
    if (wsClient) {
      try {
        wsClient.close()
      } catch {
        // ignore
      }
      wsClient = null
    }
    interimSegment.value = ''
    isProcessingSegment.value = false
    return
  }

  const segmentSeconds = Math.max(1, recordingSeconds.value)
  isProcessingSegment.value = true
  isRecording.value = false
  clearDurationTimer()
  closeAudioPipeline()
  recordingSeconds.value = 0

  const capturedFrames = [...pcmFrameQueue]
  pcmFrameQueue.length = 0
  pcmRemainder = []
  const runId = ++transcribeRunId

  void transcribeCapturedFrames(capturedFrames, runId)
    .then((text) => {
      if (runId !== transcribeRunId) return
      appendDraftSegment(text)
      draftDurationSeconds.value += segmentSeconds
      if (text) {
        segmentCount.value += 1
        const segmentWords = extractTokens(text).length
        const segmentWpm = Number(((segmentWords / segmentSeconds) * 60).toFixed(1))
        segmentMetricsList.value.push({
          index: segmentCount.value,
          durationSeconds: segmentSeconds,
          wordCount: segmentWords,
          wpm: segmentWpm,
          preview: text.slice(0, 24),
        })
      }
    })
    .catch((error) => {
      if (runId !== transcribeRunId) return
      const message = error instanceof Error ? error.message : 'Failed to transcribe segment.'
      lastRecognitionError.value = message
      ElMessage.error(message)
    })
    .finally(() => {
      if (runId !== transcribeRunId) return
      interimSegment.value = ''
      isProcessingSegment.value = false
    })
}

function submitTranscript() {
  if (!draftTranscript.value.trim()) {
    ElMessage.warning('No transcript to submit.')
    return
  }
  blurActiveElement()
  preserveScrollPosition()
  if (interimSegment.value.trim()) {
    appendDraftSegment(interimSegment.value)
    interimSegment.value = ''
  }
  submittedTranscript.value = draftTranscript.value.trim()
  submittedDurationSeconds.value = draftDurationSeconds.value
  ElMessage.success('Transcript submitted. Features 2/3 updated.')
}

function clearDraft() {
  if (isRecording.value || isProcessingSegment.value) {
    ElMessage.warning('Stop recording segment before clearing.')
    return
  }
  blurActiveElement()
  preserveScrollPosition()
  draftTranscript.value = ''
  interimSegment.value = ''
  submittedTranscript.value = ''
  recordingSeconds.value = 0
  draftDurationSeconds.value = 0
  submittedDurationSeconds.value = 0
  segmentCount.value = 0
  segmentMetricsList.value = []
  lastIflytekCode.value = null
  lastRecognitionError.value = ''
}

function resetSession() {
  blurActiveElement()
  preserveScrollPosition()
  stopSegment()
  clearDraft()
  ElMessage.success('Session cleared.')
}

function downloadFile(content: string, fileName: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function exportAsJson() {
  const payload = {
    provider: 'iflytek',
    appId: appId.value,
    language: language.value,
    segmentDurationSeconds: recordingSeconds.value,
    draftDurationSeconds: draftDurationSeconds.value,
    submittedDurationSeconds: submittedDurationSeconds.value,
    submittedWordCount: wordCount.value,
    submittedWordsPerMinute: wordsPerMinute.value,
    segments: segmentCount.value,
    fillerWords: Object.fromEntries(fillerStats.value),
    keywords: keywordStats.value.map(([word, count]) => ({ word, count })),
    summary: summary.value,
    draftTranscript: draftTranscript.value,
    submittedTranscript: submittedTranscript.value,
    segmentMetrics: segmentMetricsList.value,
  }
  downloadFile(JSON.stringify(payload, null, 2), 'speech-session.json', 'application/json')
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true

  if (target instanceof HTMLTextAreaElement) {
    return !target.readOnly && !target.disabled
  }

  if (target instanceof HTMLInputElement) {
    return !target.readOnly && !target.disabled
  }

  return false
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if (event.code !== 'Space') return
  event.preventDefault()
  event.stopPropagation()
  if (isEditableElement(event.target)) return
  preserveScrollPosition()
  if (event.repeat) return
  blurActiveElement()
  isSpacePressed.value = true
  void startSegment()
}

function onGlobalKeyPress(event: KeyboardEvent) {
  if (event.code !== 'Space') return
  event.preventDefault()
  event.stopPropagation()
  if (isEditableElement(event.target)) return
  preserveScrollPosition()
}

function onGlobalKeyUp(event: KeyboardEvent) {
  if (event.code !== 'Space') return
  event.preventDefault()
  event.stopPropagation()
  if (isEditableElement(event.target)) return
  preserveScrollPosition()
  if (!isSpacePressed.value) return
  isSpacePressed.value = false
  stopSegment()
}

onMounted(async () => {
  try {
    const auth = await getIflytekAuth()
    appId.value = auth.appId ?? ''
  } catch {
    // iFlytek env may not be configured yet
  }
  document.addEventListener('keydown', onGlobalKeyDown, true)
  document.addEventListener('keypress', onGlobalKeyPress, true)
  document.addEventListener('keyup', onGlobalKeyUp, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onGlobalKeyDown, true)
  document.removeEventListener('keypress', onGlobalKeyPress, true)
  document.removeEventListener('keyup', onGlobalKeyUp, true)
  stopSegment()
})
</script>

<template>
  <div class="page">
    <header class="hero">
      <h1>Speech Coach</h1>
      <p>Real-time speech recognition, transcript insights, and interactive dashboard.</p>
    </header>

    <el-card class="card">
      <template #header>
        <div class="card-header">
          <span>Feature 1: Push-to-talk Recognition</span>
          <el-tag :type="isRecording ? 'success' : isProcessingSegment ? 'warning' : 'info'">
            {{ statusLabel }}
          </el-tag>
        </div>
      </template>

      <div class="controls">
        <el-select v-model="language" class="lang-select">
          <el-option label="Chinese (zh_cn)" value="zh_cn" />
          <el-option label="English (en_us)" value="en_us" />
        </el-select>
        <el-button
          type="primary"
          :disabled="!canStart"
          @mousedown.prevent="startSegment"
          @mouseup.prevent="stopSegment"
          @touchstart.prevent="startSegment"
          @touchend.prevent="stopSegment"
        >
          Hold to talk
        </el-button>
        <el-button type="warning" :disabled="!isRecording && !isProcessingSegment" @click="stopSegment">
          Stop Segment
        </el-button>
        <el-button type="success" :disabled="!canSubmit" @click="submitTranscript">Submit</el-button>
        <el-button @click="clearDraft">Clear Draft</el-button>
        <el-button type="danger" plain @click="resetSession">New Session</el-button>
      </div>
      <div class="hint">
        Press and hold <strong>Space</strong> to record, release to finish one segment.
        Transcript stays in the box until you clear it.
      </div>

      <div class="stats-grid">
        <el-statistic title="Duration" :value="recordingSeconds">
          <template #suffix>s</template>
        </el-statistic>
        <el-statistic title="Words" :value="wordCount" />
        <el-statistic title="WPM" :value="wordsPerMinute" />
        <el-statistic title="Filler words" :value="totalFillerCount" />
      </div>

      <el-input
        :model-value="fullTranscript"
        type="textarea"
        :rows="8"
        readonly
        @focus="onDraftFocus"
        placeholder="Draft transcript (segments are appended here)"
      />

      <div class="debug-panel">
        <div><strong>Provider:</strong> iFlytek</div>
        <div><strong>Engine:</strong> {{ recognitionEngine }}</div>
        <div><strong>App ID:</strong> {{ appId || 'Not loaded (check server env)' }}</div>
        <div><strong>Space pressed:</strong> {{ isSpacePressed ? 'yes' : 'no' }}</div>
        <div><strong>Last code:</strong> {{ lastIflytekCode ?? 'none' }}</div>
        <div><strong>Segments:</strong> {{ segmentCount }}</div>
        <div><strong>Last error:</strong> {{ lastRecognitionError || 'none' }}</div>
      </div>
    </el-card>

    <el-card class="card">
      <template #header>
        <span>Feature 2: Analysis & Export (after Submit)</span>
      </template>
      <div class="analysis-layout">
        <div class="analysis-left">
          <p class="hint" v-if="!analysisTranscript">
            Click <strong>Submit</strong> to run Feature 2 on the current draft transcript.
          </p>
          <p class="summary">{{ summary }}</p>
          <div class="keywords">
            <el-tag
              v-for="([word, count], index) in keywordStats"
              :key="`${word}-${index}`"
              class="keyword-tag"
              type="primary"
            >
              {{ word }} ({{ count }})
            </el-tag>
            <span v-if="keywordStats.length === 0" class="hint">No keywords yet.</span>
          </div>
        </div>
        <div class="analysis-right">
          <div class="analysis-actions">
            <el-button size="small" type="primary" plain @click="exportAsJson">
              Export JSON
            </el-button>
          </div>
          <div class="analysis-meta">
            <span>Words: {{ wordCount }}</span>
            <span>WPM: {{ wordsPerMinute }}</span>
            <span>Segments: {{ segmentCount }}</span>
          </div>
          <div class="chart-box">
            <h3>Top Keywords</h3>
            <v-chart class="chart" :option="keywordChartOption" autoresize />
          </div>
        </div>
      </div>
    </el-card>

    <el-card class="card">
      <template #header>
        <span>Feature 3: WPM Dashboard</span>
      </template>
      <div class="feature3-grid">
        <div class="analysis-meta">
          <span>Avg WPM: {{ averageSegmentWpm }}</span>
          <span>Max WPM: {{ maxSegmentWpm }}</span>
          <span>Min WPM: {{ minSegmentWpm }}</span>
        </div>
        <p class="summary">{{ pacingFeedback }}</p>
        <div class="chart-box">
          <h3>WPM Trend by Segment</h3>
          <v-chart class="chart" :option="segmentWpmChartOption" autoresize />
        </div>
      </div>
    </el-card>
  </div>
</template>
