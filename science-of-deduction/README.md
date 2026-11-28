# The Science of Deduction — Desktop Edition 2.0

**You play Sherlock Holmes.** The player is the consulting detective and leads the investigation, examines evidence, questions contacts, writes the theory and submits the final deduction.

## Included in this build
- Electron desktop shell with a dark laptop/workstation interface.
- Three authored, original mystery cases with suspects, timelines, six exhibits each and sealed solution data.
- Watson (medical reasoning), Lestrade (police procedure), Mrs Hudson (social insight) and Moriarty (adversary/case-giver) character chat personas.
- Live OpenAI character conversations using `gpt-4o-mini`.
- AI case generator with JSON schema and basic structural validation (4 suspects, 7 exhibits, culprit must match a suspect).
- Evidence locker with exhibit transcripts and support for user-uploaded images, audio, video, PDF and text files.
- Microphone voice-note recording using the system media device, subject to OS permission.
- Deduction worksheet requiring culprit, motive, method and evidence chain.
- Local persistence for messages, notes, custom cases, uploaded evidence and submitted theories.
- Secure API key storage through Electron `safeStorage`.

## Requirements
- Node.js 20+
- npm
- OpenAI API key for live AI chat and case generation. API usage may incur charges.

## Run locally
```bash
npm install
npm run dev
```

## Build desktop installers
```bash
npm run dist
```
Electron Builder is configured for Windows NSIS, macOS DMG and Linux AppImage. Build on the target operating system for best results.

## AI setup
Open **Settings**, paste your OpenAI API key and choose **Save Key Securely**. The key is stored by the Electron main process using `safeStorage`; it is not exposed to the renderer. AI requests are sent directly to OpenAI's Chat Completions API.

## Privacy
- The app stores case progress in Electron's user-data folder on this computer.
- API key encryption depends on the operating system's secure-storage support.
- When you chat or generate a case, the relevant prompt and case information are sent to OpenAI.
- User-uploaded evidence is stored in the local save file as data URLs. Large videos can make the save file large; keep attachments modest.

## Honest limitations
This is a substantially expanded playable desktop prototype, not a production-validated commercial release:
- AI-generated mysteries receive structural validation, not a full automated proof/fairness audit. Review each generated mystery before treating it as a fair-play puzzle.
- The built-in exhibit records are fictional text-based evidence. User-uploaded media can be viewed or played inside the locker; the project does not ship with licensed BBC footage or authentic police evidence.
- Voice recording requires microphone permission and a supported desktop environment.
- Character conversations are AI-generated and may occasionally be inaccurate; the case facts remain the authored case bible.
- The three authored cases are complete short-form mysteries, but actual multi-day pacing is not enforced with artificial wait timers.

All mysteries are fictional and original. The project is not affiliated with the BBC Sherlock series or its rights holders.
