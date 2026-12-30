// Record detail / receipt modal of the Activity & History hub (veterinary/ActivityHistory.jsx): full
// prescription, diagnosis report, consultation, call log and watermarked payment receipt, with print,
// share and MFS re-check. (The old Clinical Log list was replaced by the hub.)
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Printer,
  Share2,
  X,
} from 'lucide-react'
import { updatePaymentRecordsByPaymentId } from '../lib/clinicalLogsStore.js'
import { storedAge } from '../lib/prescriptionSync.js'
import DocWatermark from '../components/DocWatermark.jsx'
import DxResultPanel from '../components/DxResultPanel.jsx'
import {
  PAYMENT_STATUS_FAILED,
  PAYMENT_STATUS_PENDING,
  isPaymentSettled,
  paymentStatusKey,
  recheckMfsPayment,
  verifiedRecordPatch,
} from '../lib/mfsPaymentsApp.js'
import './MfsCheckout.css'
import {
  REPORTER_ROLES,
  ZOONOTIC_HUMAN_PRECAUTIONS,
  getDiagnosisDisplayTitle,
  getZoonoticInfo,
  normalizeReporterSource,
} from '../lib/oneHealthSurveillance.js'
import { buildDigitalReceiptMarkup } from '../lib/paymentAdapter.js'
import { formatVetHeaderDisplay } from '../lib/doctorsStore.js'
import { formatDoctorName } from '../lib/vetDirectory.js'
import { formatManualSupervisorDraftStamp } from '../lib/rxSecurityHelper.js'
import { DOC_WATERMARK_CSS, docWatermarkHtml } from '../lib/docWatermark.js'

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch])
}

function formattedDate(value, locale, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale, options)
}

function safeText(value, fallback) {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function wrapPrintDocument(title, bodyHtml) {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 15mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #1e293b; margin: 24px; line-height: 1.45; font-size: 13px; }
    .doc-header { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 12px; border-bottom: 2px solid #15803d; }
    .doc-title { font-size: 20px; font-weight: 800; color: #15803d; margin: 0; }
    .doc-subtitle { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 700; margin-top: 2px; }
    .doc-meta-right { text-align: right; }
    .doc-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin: 14px 0; padding: 12px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12px; }
    .doc-grid-4 { grid-template-columns: repeat(4, 1fr); }
    .doc-cell span { display: block; font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; }
    .doc-cell strong { font-size: 12px; color: #0f172a; }
    .doc-box { margin: 12px 0; padding: 10px 14px; border-left: 4px solid #15803d; background: #f0fdf4; border-radius: 0 8px 8px 0; }
    .doc-box h3 { margin: 0 0 4px 0; font-size: 13px; color: #166534; }
    .doc-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 12px; }
    .doc-table th { background: #f1f5f9; color: #334155; font-weight: 700; text-align: left; padding: 8px 10px; border: 1px solid #cbd5e1; }
    .doc-table td { padding: 8px 10px; border: 1px solid #e2e8f0; vertical-align: top; }
    .doc-table tr:nth-child(even) { background: #f8fafc; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 11px; }
    .badge-meat { background: #dcfce7; color: #166534; }
    .badge-egg { background: #fef3c7; color: #92400e; }
    .doc-advice { margin: 14px 0; padding: 10px 14px; background: #fafafa; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12px; white-space: pre-wrap; }
    .doc-footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; padding-top: 15px; border-top: 1px solid #e2e8f0; }
    .doc-sig { text-align: center; width: 180px; }
    .doc-sig-line { border-bottom: 1px solid #0f172a; height: 35px; margin-bottom: 5px; }
    .doc-notice { font-size: 10px; color: #64748b; max-width: 390px; line-height: 1.4; }
    .doc-sheet { position: relative; overflow: hidden; padding: 6px 2px; }
${DOC_WATERMARK_CSS}
    .doc-draft-diagonal-banner {
      position: fixed;
      top: 44%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      padding: 8px 22px;
      border: 2px dashed rgba(180, 83, 9, 0.72);
      border-radius: 8px;
      background: rgba(254, 243, 199, 0.85);
      color: #92400e;
      font-size: 14px;
      font-weight: 900;
      letter-spacing: 0.07em;
      pointer-events: none;
      z-index: 5;
      white-space: nowrap;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-dual-attribution { margin-top: 12px; padding: 8px 12px; border: 1px solid #d1fae5; background: #f0fdf4; border-radius: 6px; font-size: 11px; color: #064e3b; display: grid; gap: 3px; }
    .doc-verify-strip { margin-top: 10px; padding-top: 7px; border-top: 1px dashed #cbd5e1; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; font-size: 10px; color: #475569; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <div class="doc-sheet">
    ${bodyHtml}
  </div>
  <script>window.addEventListener('load', () => window.print())</script>
</body>
</html>`
}

function prescriptionMarkup(prescription) {
  const medications = Array.isArray(prescription.medications) ? prescription.medications : []
  const dateStr = prescription.formattedDate
    || (prescription.timestamp ? new Date(prescription.timestamp).toLocaleString('en-BD', { dateStyle: 'medium', timeStyle: 'short' }) : new Date().toLocaleString())
  const rxVerifId = prescription.rxCode || prescription.id || 'PMX-RX-VERIFIED'
  const isManualDraft = Boolean(prescription.manualSupervisor && prescription.manualSupervisorName)
  const isDraftPending = isManualDraft || prescription.status === 'pending_approval' || prescription.status === 'draft' || prescription.status === 'draft_manual_supervisor'
  const preparedByName = prescription.preparedByName || ''
  const verifiedByName = prescription.verifiedByName || prescription.vetName || 'Registered Veterinarian'
  const verifiedRegNo = prescription.verifiedByRegNo || prescription.bvcRegNo || prescription.registrationNumber || ''
  const draftBannerText = isManualDraft
    ? formatManualSupervisorDraftStamp({
        internName: preparedByName,
        manualSupervisorName: prescription.manualSupervisorName,
      })
    : 'DRAFT — PENDING REGISTERED VET VERIFICATION'

  return wrapPrintDocument(`Prescription - ${prescription.diagnosis || 'PoultryMedix'}`, `
    ${docWatermarkHtml({ caption: 'PoultryMedix • Verified Digital Veterinary Rx' })}
    ${isDraftPending ? `<div class="doc-draft-diagonal-banner">${escapeHtml(draftBannerText)}</div>` : ''}
    <div class="doc-header">
      <div>
        <h1 class="doc-title">POULTRY VETERINARY PRESCRIPTION</h1>
        <div class="doc-subtitle">Bangladesh DLS &amp; DGDA Antimicrobial Stewardship Compliant</div>
      </div>
      <div class="doc-meta-right">
        <div style="font-size:15px;font-weight:800;color:#0f172a;">${escapeHtml(formatVetHeaderDisplay(formatDoctorName(prescription.vetName) || 'Registered Veterinarian', prescription.vetDegrees))}</div>
        <div style="font-size:11px;color:#047857;font-weight:700;">${escapeHtml(prescription.bvcRegNo || prescription.registrationNumber || '')}</div>
        <div style="font-size:11px;color:#64748b;">${escapeHtml(prescription.clinicDetails || '')}</div>
      </div>
    </div>

    <div class="doc-grid doc-grid-4">
      <div class="doc-cell"><span>Farmer Name</span><strong>${escapeHtml(prescription.farmerName || 'Registered Farmer')}</strong></div>
      <div class="doc-cell"><span>District</span><strong>${escapeHtml(prescription.district || 'Not given')}</strong></div>
      <div class="doc-cell"><span>Flock Type</span><strong>${escapeHtml(prescription.flockType || prescription.birdType || 'Broiler')} (${escapeHtml(prescription.flockSize || '—')} birds${prescription.age ? ` · ${escapeHtml(storedAge(prescription.age))}` : ''})</strong></div>
      <div class="doc-cell"><span>Date &amp; Time</span><strong>${escapeHtml(dateStr)}</strong></div>
    </div>

    <div class="doc-box">
      <h3>Rx &amp; Diagnosis: ${escapeHtml(prescription.diagnosis || 'Flock Consultation')}</h3>
      ${(prescription.historyNotes || prescription.complaints?.length) ? `<p style="margin:0 0 3px;font-size:11px;color:#475569;"><strong>History / Complaints:</strong> ${escapeHtml([prescription.historyNotes, ...(Array.isArray(prescription.complaints) ? prescription.complaints : [prescription.complaints])].filter(Boolean).join(' · '))}</p>` : ''}
      ${prescription.clinicalSigns ? `<p style="margin:0;font-size:11px;color:#475569;"><strong>Clinical Signs:</strong> ${escapeHtml(prescription.clinicalSigns)}</p>` : ''}
    </div>

    <table class="doc-table">
      <thead>
        <tr>
          <th style="width:28px">#</th>
          <th>Medication (Trade &amp; Generic)</th>
          <th>Dosage &amp; Frequency</th>
          <th>Duration</th>
          <th>Meat Withdrawal</th>
          <th>Egg Withdrawal</th>
        </tr>
      </thead>
      <tbody>
        ${medications.length ? medications.map((m, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>
              <strong>${escapeHtml(m.tradeName || m.name || 'Prescribed Compound')}</strong>
              ${m.genericName ? `<br><small style="color:#64748b">${escapeHtml(m.genericName)} (${escapeHtml(m.antibioticClass || 'Antimicrobial')})</small>` : ''}
            </td>
            <td>${escapeHtml(m.dosage || 'Not stated')}<br><small style="color:#64748b">${escapeHtml(m.frequency || '')}</small></td>
            <td>${escapeHtml(m.duration || 'Not stated')}</td>
            <td><span class="badge badge-meat">${escapeHtml(m.meatWithdrawalDays || m.withdrawal || 'Not stated')}</span></td>
            <td><span class="badge badge-egg">${escapeHtml(m.eggWithdrawalDays || 'Not stated')}</span></td>
          </tr>
        `).join('') : `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:16px;">No specific pharmaceuticals listed. Maintain supportive biosecurity.</td></tr>`}
      </tbody>
    </table>

    ${prescription.advice || prescription.transcription ? `
      <div class="doc-advice"><strong>Veterinarian Instructions &amp; Biosecurity Advice:</strong>\n${escapeHtml(prescription.advice || prescription.transcription)}</div>
    ` : ''}

    ${prescription.followUpDate ? `<div style="font-size:11px;color:#1e40af;margin-top:6px;"><strong>Scheduled Follow-Up:</strong> ${escapeHtml(prescription.followUpDate)}</div>` : ''}

    <div class="doc-footer">
      <div class="doc-notice">
        <strong>Statutory Antimicrobial Stewardship Notice:</strong><br>
        Administer strictly according to prescribed dosage and duration. Under Bangladesh DLS and DGDA regulations, meat and egg withdrawal periods must be strictly honored before food chain marketing.
      </div>
      <div class="doc-sig">
        <div class="doc-sig-line"></div>
        <strong style="font-size:11px;">Registered Veterinarian</strong><br>
        <small style="color:#64748b;font-size:10px;">Signature &amp; Seal</small>
      </div>
    </div>
    ${preparedByName ? `
      <div class="doc-dual-attribution">
        <div><strong>Prepared by:</strong> Dr. ${escapeHtml(preparedByName.replace(/^Dr\.?\s*/i, ''))}, Intern Veterinarian</div>
        ${isManualDraft
          ? `<div><strong>Requires Physical Supervisor Signature:</strong> ${escapeHtml(prescription.manualSupervisorName)} (${escapeHtml(prescription.manualSupervisorDesignationOrg || prescription.clinicDetails || 'Supervising Veterinarian')}${prescription.manualSupervisorBvcNo ? ` · BVC: ${escapeHtml(prescription.manualSupervisorBvcNo)}` : ''})</div>`
          : `<div><strong>Verified &amp; Authorized by:</strong> Dr. ${escapeHtml(verifiedByName.replace(/^Dr\.?\s*/i, ''))}${verifiedByName.toLowerCase().includes('dvm') ? '' : ', DVM'} (BVC Reg. No: ${escapeHtml(verifiedRegNo)})</div>`}
      </div>
    ` : ''}
    <div class="doc-verify-strip">
      <span><strong>Rx Verification ID:</strong> ${escapeHtml(rxVerifId)}</span>
      <span><strong>Timestamp:</strong> ${escapeHtml(dateStr)}</span>
      <span>Generated via PoultryMedix Clinical Stewardship Platform</span>
    </div>
  `)
}

function diagnosisMarkup(record) {
  const dateStr = record.formattedDate || new Date(record.timestamp || Date.now()).toLocaleString()
  const breakdown = Array.isArray(record.breakdown) ? record.breakdown : []

  return wrapPrintDocument(`Smart Diagnosis - ${record.primaryDisease || 'Report'}`, `
    <div class="doc-header">
      <div>
        <h1 class="doc-title">POULTRYMEDIX AI TRIAGE REPORT</h1>
        <div class="doc-subtitle">Multimodal Flock Health Screening &amp; Biosecurity Guidance</div>
      </div>
      <div class="doc-meta-right">
        <div style="font-size:12px;font-weight:700;">Date: ${escapeHtml(dateStr)}</div>
        <div style="font-size:11px;color:#047857;">District: ${escapeHtml(record.district || 'Not given')}</div>
      </div>
    </div>

    <div class="doc-box">
      <h3>Primary Screened Condition: ${escapeHtml(record.primaryDisease || 'Clinical Screening')} (${escapeHtml(record.confidencePercent || '—')})</h3>
      <p style="margin:0;font-size:11px;color:#475569;">Modalities Used: ${escapeHtml((record.inputModalities || ['text']).join(', '))}</p>
    </div>

    ${breakdown.length ? `
      <table class="doc-table">
        <thead><tr><th>Condition</th><th>Model Match Confidence</th></tr></thead>
        <tbody>
          ${breakdown.map((b) => `<tr><td>${escapeHtml(b.disease || b.label)}</td><td><strong>${escapeHtml(b.confidencePercent || `${Number(b.probability || 0).toFixed(1)}%`)}</strong></td></tr>`).join('')}
        </tbody>
      </table>
    ` : ''}

    <div class="doc-advice"><strong>AI Clinical Guidance &amp; Biosecurity Protocol:</strong>\n${escapeHtml(record.guidanceSummary || 'Consult a licensed veterinarian for clinical diagnosis and prescription.')}</div>

    <div class="doc-footer">
      <div class="doc-notice">
        <strong>Veterinary Consulting Notice:</strong> This report is for informational triage guidance only and is not a veterinary diagnosis or prescription. Always consult a BVC-registered veterinarian before administering treatments.
      </div>
    </div>
  `)
}

function surveillanceMarkup(record) {
  const disease = record.disease || record.primaryDisease || 'Field Report'
  const zoonotic = getZoonoticInfo(disease)
  const dateStr = record.formattedDate || new Date(record.timestamp || Date.now()).toLocaleString()
  const roleMeta = REPORTER_ROLES[normalizeReporterSource(record.reporterRole || record.source)]
  return wrapPrintDocument(`One-Health Surveillance - ${disease}`, `
    <div class="doc-header">
      <div>
        <h1 class="doc-title">ONE-HEALTH SURVEILLANCE REPORT</h1>
        <div class="doc-subtitle">${escapeHtml(roleMeta.labelEn)} · Bangladesh Poultry Surveillance Network</div>
      </div>
      <div class="doc-meta-right">
        <div style="font-size:12px;font-weight:700;">Date: ${escapeHtml(dateStr)}</div>
        <div style="font-size:11px;color:#047857;">${escapeHtml(record.district || 'Not given')}${record.upazila ? ` · ${escapeHtml(record.upazila)}` : ''}</div>
      </div>
    </div>

    <div class="doc-grid doc-grid-4">
      <div class="doc-cell"><span>Reporter Source</span><strong>${escapeHtml(roleMeta.labelEn)}</strong></div>
      <div class="doc-cell"><span>Reporter / Center</span><strong>${escapeHtml(record.reporterName || roleMeta.labelEn)}</strong></div>
      <div class="doc-cell"><span>Bird Species</span><strong>${escapeHtml(record.species || 'Broiler')}</strong></div>
      <div class="doc-cell"><span>Mortality Count</span><strong>${escapeHtml(Number(record.mortalityCount) || 0)} birds</strong></div>
    </div>

    <div class="doc-box" style="${zoonotic.isZoonotic ? 'border-left-color:#b91c1c;background:#fef2f2;' : ''}">
      <h3 style="${zoonotic.isZoonotic ? 'color:#991b1b;' : ''}">
        Detected Disease: ${escapeHtml(disease)}
        ${zoonotic.isZoonotic ? ' — [⚠️ ZOONOTIC RISK: Human-Animal Transmission]' : ''}
      </h3>
      <p style="margin:4px 0 0;font-size:12px;">Antibiotic Prescribed / Reported: <strong>${escapeHtml(record.antibioticPrescribed || 'None / Supportive Only')}</strong></p>
    </div>

    ${record.notes ? `<div class="doc-advice"><strong>Field / Lab Notes:</strong>\n${escapeHtml(record.notes)}</div>` : ''}
    ${zoonotic.isZoonotic ? `<div class="doc-notice" style="margin-top:12px;color:#991b1b;"><strong>One-Health Biosecurity Protocol:</strong> Wear PPE (N95 mask, gloves, goggles), deep-bury dead birds with quicklime, and notify local ULO / DLS helpline 16358 immediately.</div>` : ''}
  `)
}

function buildSurveillanceShareText(record) {
  const disease = record.disease || record.primaryDisease || 'Field Case'
  const zoonotic = getZoonoticInfo(disease)
  const roleMeta = REPORTER_ROLES[normalizeReporterSource(record.reporterRole || record.source)]
  return `🛡️ *PoultryMedix One-Health Surveillance Report*
📅 ${record.formattedDate || new Date(record.timestamp || Date.now()).toLocaleString()}
📍 ${record.district || 'Not given'}${record.upazila ? `, ${record.upazila}` : ''}
🏛️ Source: ${roleMeta.labelEn} (${record.reporterName || ''})
🐓 Species: ${record.species || 'Poultry'} | Mortality: ${Number(record.mortalityCount) || 0}
🩺 Disease: ${disease}${zoonotic.isZoonotic ? ' [⚠️ ZOONOTIC RISK]' : ''}
💊 Antibiotic: ${record.antibioticPrescribed || 'None / Supportive Only'}
${record.notes ? `📝 Notes: ${record.notes}` : ''}`
}

function consultationMarkup(record) {
  const bookingDate = record.bookingDate || record.date || '—'
  const bookingTime = record.bookingTime || record.time || '—'
  return wrapPrintDocument(`Vet Booking - ${record.doctorName || record.vetName || 'Consultation'}`, `
    ${docWatermarkHtml({ caption: 'PoultryMedix • Consultation Booking Slip' })}
    <div class="doc-header">
      <div>
        <h1 class="doc-title">VETERINARY CONSULTATION BOOKING SLIP</h1>
        <div class="doc-subtitle">PoultryMedix Telemedicine Appointment &amp; Fee Record</div>
      </div>
      <div class="doc-meta-right">
        <div style="font-size:13px;font-weight:800;">${escapeHtml(formatDoctorName(record.doctorName || record.vetName) || 'Registered Veterinarian')}</div>
        <div style="font-size:11px;color:#047857;">${escapeHtml(record.bvcRegNo || '')}</div>
      </div>
    </div>

    <div class="doc-grid">
      <div class="doc-cell"><span>Scheduled Date &amp; Time</span><strong>${escapeHtml(bookingDate)} at ${escapeHtml(bookingTime)}</strong></div>
      <div class="doc-cell"><span>Clinic / Center</span><strong>${escapeHtml(record.clinicDetails || 'PoultryMedix Vet Care')}</strong></div>
      <div class="doc-cell"><span>Farmer Name</span><strong>${escapeHtml(record.farmerName || 'Registered Farmer')}</strong></div>
      <div class="doc-cell"><span>Farm &amp; District</span><strong>${escapeHtml([record.farmName, record.district].filter(Boolean).join(' · '))}</strong></div>
      <div class="doc-cell"><span>Payment Method</span><strong>${escapeHtml(record.paymentMethodLabel || record.paymentMethod || 'bKash')}</strong></div>
      <div class="doc-cell"><span>Consultation Fee</span><strong>৳ ${escapeHtml(Number(record.amount) || 500)} (${escapeHtml(record.paymentStatus || 'Completed')})</strong></div>
    </div>

    <div class="doc-box">
      <h3>Main Clinical Concern</h3>
      <p style="margin:0;font-size:12px;">${escapeHtml(record.concern || 'General poultry consultation')}</p>
    </div>
  `)
}

function callSessionMarkup(record) {
  const dateStr = record.formattedDate || new Date(record.timestamp || Date.now()).toLocaleString()
  return wrapPrintDocument(`Consultation Call - ${record.doctorName || 'Vet'}`, `
    <div class="doc-header">
      <div>
        <h1 class="doc-title">TELEMEDICINE CONSULTATION CALL LOG</h1>
        <div class="doc-subtitle">PoultryMedix Live Veterinary Session Record</div>
      </div>
      <div class="doc-meta-right">
        <div style="font-size:13px;font-weight:800;">${escapeHtml(formatDoctorName(record.doctorName || record.vetName) || 'Registered Veterinarian')}</div>
        <div style="font-size:11px;color:#047857;">${escapeHtml(record.bvcRegNo || '')}</div>
      </div>
    </div>

    <div class="doc-grid doc-grid-4">
      <div class="doc-cell"><span>Call Mode</span><strong>${escapeHtml(record.callType || 'Audio')} Call</strong></div>
      <div class="doc-cell"><span>Duration</span><strong>${escapeHtml(record.duration || '00:01')}</strong></div>
      <div class="doc-cell"><span>Room / Ref</span><strong>${escapeHtml(record.roomId || record.roomCode || record.bookingId || 'PMX-ROOM')}</strong></div>
      <div class="doc-cell"><span>Recorded At</span><strong>${escapeHtml(dateStr)}</strong></div>
    </div>

    <div class="doc-box">
      <h3>Farmer &amp; Flock Concern (${escapeHtml(record.farmerName || 'Registered Farmer')} · ${escapeHtml(record.district || 'Not given')})</h3>
      <p style="margin:0;font-size:12px;">${escapeHtml(record.concern || 'Telemedicine clinical consultation')}</p>
    </div>
  `)
}

async function shareTextRecord({ title, text }, onStatus, language) {
  try {
    if (navigator.share) {
      await navigator.share({ title, text })
      onStatus(language === 'bn' ? 'সফলভাবে শেয়ার করা হয়েছে!' : 'Shared successfully!')
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text)
      onStatus(language === 'bn' ? 'সারাংশ ক্লিপবোর্ডে কপি করা হয়েছে!' : 'Summary copied to clipboard!')
    } else {
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank')
      onStatus(language === 'bn' ? 'শেয়ার অপশন খোলা হয়েছে!' : 'Opened share options!')
    }
  } catch (error) {
    if (error.name !== 'AbortError') {
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank')
    }
  }
}

function buildPrescriptionShareText(record) {
  const meds = Array.isArray(record.medications) ? record.medications : []
  const medSummary = meds
    .map(
      (m, i) =>
        `${i + 1}. ${m.tradeName || m.name} (${m.genericName || ''}) - Dose: ${m.dosage || 'Not stated'} | Meat: ${m.meatWithdrawalDays || m.withdrawal || 'Not stated'} | Eggs: ${m.eggWithdrawalDays || 'Not stated'}`
    )
    .join('\n')

  return `📋 *PoultryMedix Veterinary Prescription*
📅 Date & Time: ${record.formattedDate || new Date(record.timestamp || Date.now()).toLocaleString()}
📍 District: ${record.district || 'Not given'}
👨‍⚕️ Veterinarian: ${record.vetName || 'Registered Veterinarian'} (${record.bvcRegNo || 'BVC Registered'})
👤 Farmer: ${record.farmerName || 'Flock Owner'} | ${record.flockType || 'Poultry'}
🩺 Diagnosis: ${record.diagnosis || 'Clinical Diagnosis'}

💊 Prescribed Medications:
${medSummary || 'None listed'}

⚠️ Advice: ${record.advice || record.transcription || 'Observe withdrawal periods strictly.'}
🔗 Verified via PoultryMedix AI (DLS & DGDA Guidelines)`
}

function openPrintPopup(html, onStatus, labels) {
  const popup = window.open('', '_blank')
  if (!popup) {
    onStatus(labels.popupBlocked)
    return
  }
  popup.opener = null
  popup.document.open()
  popup.document.write(html)
  popup.document.close()
  onStatus(labels.pdfSaveHint)
}

/** Payment receipts in the Clinical Log carry the PoultryMedix logo watermark, like the receipt modal. */
function ReceiptWatermarkWrap({ active, caption, children }) {
  if (!active) return <>{children}</>
  return (
    <div className="pmx-receipt-sheet--watermarked" style={{ display: 'grid', gap: '12px', borderRadius: '10px' }}>
      <DocWatermark caption={caption} />
      {children}
    </div>
  )
}

/**
 * Unified Details Modal for Prescriptions, Smart Diagnosis, Vet Bookings, payments (watermarked
 * receipt) and AI Chats. Opened from the Activity & History hub (ActivityHistory.jsx), which replaced
 * the old Clinical Log list.
 */
export function RecordDetailModal({ record, locale, language, labels, t, onClose, onStatus, userRole = 'farmer' }) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  // MFS payments: a pending payment can be re-checked here; the stored records update in place.
  const [paymentStatusOverride, setPaymentStatusOverride] = useState('')
  const [rechecking, setRechecking] = useState(false)
  const [recheckNote, setRecheckNote] = useState('')

  const type = record.type
  const isPrescription = type === 'prescription'
  const isDiagnosis = type === 'diagnosis'
  const isSurveillance = type === 'surveillance'
  const isPayment = type === 'payment' || Boolean(record.displayAsPayment)
  const isCallSession = type === 'consultation_call'
  const isConsultation = !isPayment && !isCallSession && (type === 'consultation' || type === 'appointment')
  const isChat = type === 'chat'
  const recordPayStatus = paymentStatusOverride || record.paymentStatus || record.status || ''
  const payStatusLabel = paymentStatusKey(recordPayStatus) ? t(paymentStatusKey(recordPayStatus)) : recordPayStatus
  const canRecheckPayment = Boolean(record.paymentId) && recordPayStatus === PAYMENT_STATUS_PENDING
  const printableRecord = paymentStatusOverride
    ? { ...record, status: paymentStatusOverride, paymentStatus: paymentStatusOverride }
    : record

  async function handleRecheckPayment() {
    if (!record.paymentId || rechecking) return
    setRechecking(true)
    setRecheckNote('')
    try {
      const outcome = await recheckMfsPayment(record.paymentId)
      if (outcome.state === 'verified') {
        updatePaymentRecordsByPaymentId(record.paymentId, verifiedRecordPatch(outcome.payment))
        setPaymentStatusOverride('Verified')
        setRecheckNote(t('mfsVerifiedTitle'))
      } else if (outcome.state === 'failed') {
        updatePaymentRecordsByPaymentId(record.paymentId, { paymentStatus: PAYMENT_STATUS_FAILED, paymentStatusKey: 'mfsStatusFailed' })
        setPaymentStatusOverride(PAYMENT_STATUS_FAILED)
        setRecheckNote(t(outcome.code === 'trx_already_used' ? 'mfsErrTrxUsed' : outcome.code === 'sender_mismatch' ? 'mfsErrSenderMismatch' : 'mfsErrAmountMismatch'))
      } else if (outcome.state === 'pending') {
        setRecheckNote(t('mfsStillPending', { ref: record.trxId || record.id }))
      } else {
        setRecheckNote(t('mfsRecheckFailedNote', { ref: record.trxId || record.id }))
      }
    } finally {
      setRechecking(false)
    }
  }
  const modalDisease = record.disease || record.primaryDisease || ''
  const zoonotic = (isDiagnosis || isSurveillance) ? getZoonoticInfo(modalDisease) : { isZoonotic: false }

  const dateDisplay = formattedDate(record.timestamp || record.updatedAt || record.createdAt, locale) || record.formattedDate

  return createPortal(
    <div
      className="history-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="history-prescription-modal dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-detail-modal-title"
      >
        <header>
          <div>
            <span className="veterinary-kicker">
              {isPrescription
                ? (record.source === 'vet_issued' ? (language === 'bn' ? 'ভেটেরিনারি প্রেসক্রিপশন' : 'Registered Vet Prescription') : (language === 'bn' ? 'প্রেসক্রিপশন স্ক্যান' : 'Prescription Analysis'))
                : isSurveillance
                ? (language === 'bn' ? 'ওয়ান-হেলথ ফিল্ড ও ULO সার্ভেইল্যান্স' : 'One-Health Field / ULO Surveillance')
                : isDiagnosis
                ? (language === 'bn' ? 'স্মার্ট ডায়াগনোসিস রিপোর্ট' : 'Smart Diagnosis Report')
                : isPayment
                ? (language === 'bn' ? 'ডিজিটাল পেমেন্ট রিসিট' : 'Digital Payment Receipt')
                : isCallSession
                ? (language === 'bn' ? 'টেলিমেডিসিন কল লগ' : 'Telemedicine Call Session')
                : isConsultation
                ? (language === 'bn' ? 'ভেট কনসালটেশন বুকিং' : 'Vet Consultation Record')
                : (language === 'bn' ? 'AI চ্যাট কথোপকথন' : 'AI Chat Conversation')}
            </span>
            <h2 id="history-detail-modal-title">
              {isChat
                ? safeText(record.summary, t('historyChatTopic'))
                : (isConsultation || isPayment || isCallSession)
                ? safeText(record.doctorName || record.vetName, t('historyVetNotAssigned'))
                : record.diagnosis || getDiagnosisDisplayTitle(modalDisease, record.primaryDiseaseBn, language, t) || t('historyKind_diagnosis')}
            </h2>
            <small style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
              <Clock size={12} /> {dateDisplay}
              {!isChat && record.district && ` · 📍 ${t(`districts.${record.district}`, record.district)}${record.upazila ? `, ${record.upazila}` : ''}`}
            </small>
          </div>
          <button
            type="button"
            className="history-modal-close-btn"
            aria-label={t('close') || 'Close'}
            title={t('close') || 'Close'}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>

        <div className="history-prescription-modal-body dark:bg-gray-900 dark:text-gray-200 dark:border-gray-700">
          {/* ONE-HEALTH ZOONOTIC WARNING LAYER */}
          {zoonotic.isZoonotic && (
            <div className="surveillance-zoonotic-preview" role="alert">
              <div className="surveillance-zoonotic-badge-row">
                <span className="zoonotic-risk-badge">
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>{t('zoonoticRiskBadge')}</span>
                </span>
              </div>
              <p style={{ marginTop: '6px', fontSize: '12px' }}>
                {language === 'bn' ? zoonotic.riskNoteBn : zoonotic.riskNoteEn}
              </p>
              <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '11.5px', display: 'grid', gap: '4px' }}>
                {ZOONOTIC_HUMAN_PRECAUTIONS.slice(0, 3).map((prec) => (
                  <li key={prec.id}>
                    <strong>{language === 'bn' ? prec.titleBn : prec.titleEn}:</strong>{' '}
                    {language === 'bn' ? prec.detailBn : prec.detailEn}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* FIELD / ULO SURVEILLANCE DETAIL */}
          {isSurveillance && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', background: '#f8fafc', padding: '12px 14px', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('reporterRoleLabel')}</small>
                  <strong className="dark:text-white">
                    {language === 'bn'
                      ? (REPORTER_ROLES[normalizeReporterSource(record.reporterRole || record.source)]?.labelBn)
                      : (REPORTER_ROLES[normalizeReporterSource(record.reporterRole || record.source)]?.labelEn)}
                  </strong>
                  <div style={{ fontSize: '11px', color: '#047857' }}>{record.reporterName}</div>
                </div>
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('birdSpeciesLabel')} · {t('mortalityCountLabel')}</small>
                  <strong className="dark:text-white">{record.species || 'Broiler'}</strong>
                  <div style={{ fontSize: '11px', color: '#b91c1c', fontWeight: 700 }}>
                    {language === 'bn' ? `মৃত্যু: ${Number(record.mortalityCount) || 0} পাখি` : `${Number(record.mortalityCount) || 0} mortality`}
                  </div>
                </div>
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('antibioticPrescribedLabel')}</small>
                  <strong className="dark:text-white">{record.antibioticPrescribed || 'None / Supportive Only'}</strong>
                </div>
              </div>
              {record.notes && (
                <div style={{ padding: '10px 14px', background: '#fafafa', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                  <strong style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>{t('surveillanceNotesLabel')}:</strong>
                  <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.5 }}>{record.notes}</p>
                </div>
              )}
            </>
          )}

          {/* PRESCRIPTION DETAIL (logo watermark, like the printed Rx) */}
          {isPrescription && (
            <ReceiptWatermarkWrap active caption={language === 'bn' ? 'পোল্ট্রিমেডিক্স • ডিজিটাল ভেটেরিনারি প্রেসক্রিপশন' : 'PoultryMedix • Verified Digital Veterinary Rx'}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', background: '#f8fafc', padding: '10px 14px', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyVeterinarianUpper')}</small>
                  <strong className="dark:text-white">{formatVetHeaderDisplay(formatDoctorName(record.vetName) || t('historyVeterinarian'), record.vetDegrees)}</strong>
                  <div style={{ fontSize: '11px', color: '#15803d', fontWeight: 600 }}>{record.bvcRegNo || ''}</div>
                </div>
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyFarmerFlockUpper')}</small>
                  <strong className="dark:text-white">{record.farmerName || t('farmer')}</strong>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>📍 {record.district ? t(`districts.${record.district}`, record.district) : t('placeNotGiven')} · {t(`birdTypes.${record.flockType || 'Broiler'}`, record.flockType || 'Broiler')}{record.flockSize ? ` (${record.flockSize})` : ''}</div>
                </div>
              </div>

              {(record.historyNotes || record.clinicalSigns) && (
                <div style={{ padding: '10px 14px', background: '#fafafa', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                  {record.historyNotes && <p style={{ margin: '0 0 4px', fontSize: '12px' }}><strong>{t('rxHistoryLabel')}:</strong> {record.historyNotes}</p>}
                  {record.clinicalSigns && <p style={{ margin: 0, fontSize: '12px' }}><strong>{t('rxClinicalSignsLabel')}:</strong> {record.clinicalSigns}</p>}
                </div>
              )}

              <h3>{t('historyMedications')}</h3>
              {(Array.isArray(record.medications) ? record.medications : []).map((item, idx) => (
                <article className="history-medication-detail dark:bg-gray-800 dark:border-gray-700" key={item.id || idx}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '6px' }}>
                    <div>
                      <strong className="dark:text-white" style={{ fontSize: '13px' }}>{item.tradeName || item.name}</strong>
                      {item.genericName && <span style={{ fontSize: '12px', color: '#64748b', marginLeft: '6px' }}>({item.genericName})</span>}
                    </div>
                    <span className="prescription-status-pill is-approved" style={{ fontSize: '10px' }}>
                      {item.antibioticClass || t('antibioticBadge')}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0', fontSize: '12px' }}>
                    {[item.formulation, item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}
                  </p>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
                    <span className="badge-pill meat">{t('meatShort', 'Meat')}: {item.meatWithdrawalDays || item.withdrawal || t('rxNotStated')}</span>
                    <span className="badge-pill egg">{t('eggShort', 'Eggs')}: {item.eggWithdrawalDays || t('rxNotStated')}</span>
                  </div>
                </article>
              ))}

              {(record.advice || record.transcription) && (
                <div style={{ padding: '10px 14px', background: '#fafafa', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                  <strong style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>{t('historyAdviceHeading')}:</strong>
                  <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.5 }}>{record.advice || record.transcription}</p>
                </div>
              )}

              {record.followUpDate && (
                <p style={{ fontSize: '12px', color: '#1d4ed8' }}>
                  <strong>{t('historyFollowUpHeading')}:</strong> {record.followUpDate}
                </p>
              )}
            </ReceiptWatermarkWrap>
          )}

          {/* SMART DIAGNOSIS DETAIL */}
          {isDiagnosis && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <span className="history-metric-pill confidence">{t('historyConfidenceLabel')}: {record.level ? t(`dxLevel_${record.level}`) : record.confidencePercent || '—'}</span>
                {(record.inputModalities || []).map((mod) => (
                  <span key={mod} className="history-modality-pill dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300">
                    {mod === 'image' ? `🖼️ ${t('historyModalityImage')}` : mod === 'audio' ? `🎤 ${t('historyModalityAudio')}` : `📝 ${t('historyModalitySymptoms')}`}
                  </span>
                ))}
              </div>

              {record.symptoms && (
                <div>
                  <h3>{t('historyDxSymptoms')}</h3>
                  <p style={{ marginTop: '6px', whiteSpace: 'pre-wrap' }}>{record.symptoms}</p>
                </div>
              )}

              {/* The same card as on the day, or a short list for older records. */}
              {record.dx
                ? <DxResultPanel result={record.dx} t={t} language={language} symptoms={record.symptoms || ''} userRole={userRole} hideConsult />
                : <p className="rx-context-hint">{t('historyDxShort')}</p>}

              {!record.dx && Array.isArray(record.breakdown) && record.breakdown.length > 0 && (
                <div>
                  <h3>{t('historyPredictionBreakdown')}</h3>
                  <div style={{ display: 'grid', gap: '6px', marginTop: '6px' }}>
                    {record.breakdown.slice(0, 6).map((b, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                        <span>{getDiagnosisDisplayTitle(b.disease || b.label, b.nameBn || b.name, language, t)}</span>
                        <strong>{b.level ? t(`dxLevel_${b.level}`) : b.confidencePercent || '—'}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3>{t('historyAiClinicalGuidance')}</h3>
                <p style={{ marginTop: '6px', whiteSpace: 'pre-wrap' }}>{record.guidanceSummary || t('veterinarySafetyDisclaimer')}</p>
              </div>
            </>
          )}

          {/* PAYMENT RECEIPT / CALL SESSION / VET CONSULTATION DETAIL */}
          {(isConsultation || isPayment || isCallSession) && (
            <ReceiptWatermarkWrap
              active={isPayment || isConsultation}
              caption={isConsultation && !isPayment
                ? (language === 'bn' ? 'পোল্ট্রিমেডিক্স • বুকিং স্লিপ' : 'PoultryMedix • Booking Slip')
                : isPaymentSettled(recordPayStatus)
                ? (language === 'bn' ? 'পোল্ট্রিমেডিক্স • যাচাইকৃত রিসিট' : 'PoultryMedix • Verified Receipt')
                : (language === 'bn' ? 'পোল্ট্রিমেডিক্স • পেমেন্ট রিসিট' : 'PoultryMedix • Payment Receipt')}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', background: '#f8fafc', padding: '12px 14px', borderRadius: '10px', border: '1px solid #e2e8f0' }} className="dark:bg-gray-800 dark:border-gray-700">
                {isCallSession ? (
                  <div>
                    <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{language === 'bn' ? 'রুম আইডি, কল মোড ও সময়কাল' : 'ROOM ID, CALL MODE & DURATION'}</small>
                    <strong className="dark:text-white">{record.callType || 'Audio'} · ⏱️ {record.duration || '00:01'}</strong>
                    {(record.roomId || record.roomCode || record.bookingId) && (
                      <div style={{ fontSize: '11px', color: '#047857', fontWeight: 700 }}>
                        {record.roomId || record.roomCode || record.bookingId}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyScheduledDateTime')}</small>
                    <strong className="dark:text-white">{record.bookingDate || record.date || '—'} · {record.bookingTime || record.time || '—'}</strong>
                    {record.trxId && <div style={{ fontSize: '11px', color: '#047857', fontWeight: 700 }}>{record.trxId}</div>}
                  </div>
                )}
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyVetClinicUpper')}</small>
                  <strong className="dark:text-white">{formatDoctorName(record.doctorName || record.vetName) || 'Registered Veterinarian'}</strong>
                  <div style={{ fontSize: '11px', color: '#047857' }}>{record.clinicDetails || ''}</div>
                </div>
                <div>
                  <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyFarmerFarmUpper')}</small>
                  <strong className="dark:text-white">{record.farmerName || t('farmer')}</strong>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>{record.farmName || t('farmName')} · {record.district ? t(`districts.${record.district}`, record.district) : t('placeNotGiven')}</div>
                </div>
                {!isCallSession && (
                  <div>
                    <small style={{ color: '#64748b', display: 'block', fontSize: '10px', fontWeight: 700 }}>{t('historyFeePaymentUpper')}</small>
                    <strong className="dark:text-white">৳ {Number(record.amount) || 500} ({record.paymentMethodLabel || record.method || record.paymentMethod || 'bKash'})</strong>
                    <div style={{ fontSize: '11px', color: record.paymentId && !isPaymentSettled(recordPayStatus) ? '#b45309' : '#15803d', fontWeight: 600 }}>
                      {payStatusLabel || t('historyBookingConfirmed')}
                      {record.accountMask ? ` · ${record.accountMask}` : ''}
                    </div>
                    {record.mfsTransactionId && (
                      <div style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                        {t('mfsTrxShort')}: {record.mfsTransactionId}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {canRecheckPayment && (
                <div className="pmx-mfs-state is-pending" role="status">
                  <div>
                    <strong>{t('mfsPendingTitle')}</strong>
                    <p>{t('mfsClinicalPendingNote')}</p>
                    <div>
                      <button type="button" className="history-action-btn" onClick={handleRecheckPayment} disabled={rechecking}>
                        {rechecking ? t('mfsVerifying') : t('mfsRecheckBtn')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {recheckNote && <p className="telemedicine-status" role="status">{recheckNote}</p>}

              <div>
                <h3>{t('historyConsultationConcern')}</h3>
                <p style={{ marginTop: '4px' }}>{record.concern || t('historyNoDetails')}</p>
              </div>
            </ReceiptWatermarkWrap>
          )}

          {/* AI CHAT FULL TRANSCRIPT MODAL */}
          {isChat && (
            <div className="history-transcript dark:bg-gray-900 dark:text-gray-200 dark:border-gray-700" style={{ borderTop: 'none', padding: 0 }}>
              {(Array.isArray(record.transcript) ? record.transcript : []).map((message, index) => (
                <div
                  className={`history-transcript-message history-transcript-message--${message.role} dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200`}
                  key={`${record.id}-${index}`}
                >
                  <strong>{message.role === 'assistant' ? t('historyAssistant') : t('historyYou')}</strong>
                  <p>{message.text}</p>
                  {message.files?.length > 0 && (
                    <small style={{ color: '#059669' }}>📎 {message.files.join(', ')}</small>
                  )}
                  {message.sources?.length > 0 && (
                    <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {message.sources.map((src, sIdx) => (
                        <a
                          key={sIdx}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: '#047857', fontWeight: 700 }}
                        >
                          <ExternalLink size={11} /> {src.label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {(!record.transcript || !record.transcript.length) && <p>{t('historyNoDetails')}</p>}
            </div>
          )}
        </div>

        <footer className="history-prescription-modal-footer dark:bg-gray-800 dark:border-gray-700" style={{ flexWrap: 'wrap' }}>
          {(isPrescription || isDiagnosis || isConsultation || isSurveillance || isPayment || isCallSession) && (
            <>
              <button
                type="button"
                className="history-action-btn history-action-btn--primary"
                onClick={() =>
                  openPrintPopup(
                    isSurveillance
                      ? surveillanceMarkup(record)
                      : isPrescription
                      ? prescriptionMarkup(record)
                      : isDiagnosis
                      ? diagnosisMarkup(record)
                      : isPayment
                      ? buildDigitalReceiptMarkup(printableRecord, language)
                      : isCallSession
                      ? callSessionMarkup(record)
                      : consultationMarkup(record),
                    onStatus,
                    labels
                  )
                }
              >
                <Printer size={14} />
                <span>{labels.downloadPdf}</span>
              </button>
              <button
                type="button"
                className="history-action-btn"
                onClick={() =>
                  shareTextRecord(
                    isSurveillance
                      ? { title: `One-Health Surveillance - ${modalDisease}`, text: buildSurveillanceShareText(record) }
                      : isPrescription
                      ? { title: `PoultryMedix Prescription - ${record.diagnosis || 'Prescription'}`, text: buildPrescriptionShareText(record) }
                      : isDiagnosis
                      ? {
                          title: `PoultryMedix Triage - ${record.primaryDisease}`,
                          text: `🔬 *PoultryMedix Smart Diagnosis*\n📅 ${dateDisplay} | 📍 ${record.district || 'Not given'}\n🩺 Screened Condition: ${record.primaryDisease} (${record.confidencePercent})\n\n${record.guidanceSummary || ''}`,
                        }
                      : isCallSession
                      ? {
                          title: `PoultryMedix Call Log - ${record.doctorName || record.vetName}`,
                          text: `📞 *PoultryMedix Telemedicine Call Log*\n👨‍⚕️ Doctor: ${record.doctorName || record.vetName}\n🎧 Mode: ${record.callType || 'Audio'} | ⏱️ Duration: ${record.duration || '00:01'}\n👤 Farmer: ${record.farmerName} (${record.district})\n📝 Concern: ${record.concern}`,
                        }
                      : {
                          title: `PoultryMedix Receipt - ${record.trxId || record.vetName}`,
                          text: `💳 *PoultryMedix Vet Payment / Booking*\n🔖 Receipt ID: ${record.trxId || record.id}\n👨‍⚕️ Doctor: ${record.doctorName || record.vetName}\n📅 Date & Time: ${record.bookingDate || record.date || dateDisplay}\n👤 Farmer: ${record.farmerName} (${record.district})\n💳 Fee: ৳ ${Number(record.amount) || 500} (${record.paymentMethodLabel || record.method || record.paymentMethod}) — ${record.status || record.paymentStatus || 'Completed'}\n📝 Concern: ${record.concern}`,
                        },
                    onStatus,
                    language
                  )
                }
              >
                <Share2 size={14} />
                <span>{labels.share}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="history-action-btn"
            onClick={onClose}
          >
            <X size={14} />
            <span>{t('close') || (language === 'bn' ? 'বন্ধ করুন' : 'Close')}</span>
          </button>
        </footer>
      </section>
    </div>,
    document.body
  )
}
