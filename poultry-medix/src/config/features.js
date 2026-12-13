/**
 * Central feature flags. Keep the Flutter app's lib/core/features.dart in step with this file.
 *
 * ENABLE_AI_DIAGNOSTIC: the floating "AI Diagnostic" chat assistant (src/AIChat.jsx).
 * Temporarily hidden everywhere; the code is kept intact so it can be re-enabled by flipping this flag.
 * Smart Diagnosis (DiagnosisHub) and Prescription scanning are separate features and stay visible.
 */
export const ENABLE_AI_DIAGNOSTIC = false

/**
 * ENABLE_AUDIO_DIAGNOSIS: audio (flock sound) input in Smart Diagnosis. No audio model is trained yet,
 * so the Upload / Live buttons stay visible but only show the "temporarily unavailable" notice and no
 * audio is ever submitted or scored. Flutter: lib/core/features.dart (enableAudioDiagnosis).
 */
export const ENABLE_AUDIO_DIAGNOSIS = false
