# Speech Coach - Voice Recognition App

Speech Coach is a web-based voice recognition project built with Vue 3 and iFlytek speech services.  
It supports push-to-record interaction, transcript analysis, WPM-oriented visualization, and local history comparison.

## 1) How to Run the Project

### Prerequisites
- Node.js 18+ and npm
- An iFlytek Open Platform account with **Real-time Dictation (IAT)** enabled
- Valid credentials: `APPID`, `APIKey`, `APISecret`

### Environment Setup
Create a `.env` file in the project root:

```bash
IFLYTEK_APP_ID=your_app_id_here
IFLYTEK_API_KEY=your_api_key_here
IFLYTEK_API_SECRET=your_api_secret_here
PORT=8787
```

### Install and Start

```bash
npm install
npm run dev:all
```

Service URLs:
- Frontend: `http://localhost:5173`
- Backend: `http://localhost:8787`

### Build

```bash
npm run build
```

## 2) Project Features

### Feature 1: Push-to-Record Speech Input
- Hold `Space` (or hold `Hold to Talk`) to record one segment.
- Release the key/button to end recording and send the segment to iFlytek for transcription.
- Transcribed segments are appended to the draft transcript.
- Segment duration resets after each release.

### Feature 2: Analysis, Export, and WPM Dashboard
- `Submit` creates an analysis snapshot from the draft transcript.
- Provides:
  - Summary text
  - Top keywords with frequency
  - Metrics such as submitted word count, WPM, and filler-word count
- Includes WPM dashboard in the same panel:
  - Average / Maximum / Minimum WPM
  - WPM trend by segment
  - Target pacing range (`100-160 WPM`) and pacing feedback
- Supports exporting analysis data as `JSON`.

### Feature 3: History Comparison Panel
- Each `Submit` stores a snapshot with:
  - Submit time
  - Submitted word count and WPM
  - Full transcript snapshot
  - Top keywords and frequency
- Compares current submit vs previous submit:
  - WPM change
  - New and dropped keywords
  - Shared keyword frequency changes
- Displays all history records in the same panel.
- Click any history record to view the transcript snapshot from that submit.
- Supports selective deletion:
  - Check multiple records
  - Click `Delete Selected`
- Supports full cleanup with `Clear History`.
- Persists history in browser `localStorage` (latest 20 submits).
- `Clear Draft` and `New Session` do not clear history.

## 3) How the Project Is User-Friendly

- **Low-friction interaction:** hold-to-record behavior is simple and intuitive.
- **Stable text workflow:** transcript stays in the draft area until user clears it.
- **User control:** analysis only runs when the user clicks `Submit`, avoiding unwanted recalculation.
- **Sustainable usage:** historical comparison shows progress across multiple submissions.
- **Visual feedback:** charts and pacing indicators make speech performance easy to understand.
- **Clear operation status:** UI shows recording/transcribing/idle states.
- **Flexible editing flow:** users can collect multiple segments before final submission.

## Notes
- Best tested in Chrome or Edge.
- Microphone permission must be enabled.
- Do not expose `APISecret` in frontend code.
- History data is stored locally in the current browser (`localStorage`), not in a cloud database.
