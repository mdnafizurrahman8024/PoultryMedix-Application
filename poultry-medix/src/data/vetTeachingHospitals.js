/**
 * University veterinary teaching hospitals / faculty clinics.
 *
 * Coordinates are the university campus locations as mapped on OpenStreetMap (looked up via
 * Nominatim, Dec 2026), not individual clinic buildings. No phone numbers are listed because
 * none were verified; the finder falls back to the official DLS helpline (16358) and says so.
 */
export const UNIVERSITY_VET_TEACHING_HOSPITALS = [
  {
    id: 'vth-bau',
    shortName: 'BAU',
    nameEn: 'Veterinary Teaching Hospital, Bangladesh Agricultural University',
    nameBn: 'ভেটেরিনারি টিচিং হাসপাতাল, বাংলাদেশ কৃষি বিশ্ববিদ্যালয়',
    district: 'Mymensingh',
    upazila: 'Mymensingh Sadar',
    lat: 24.7232,
    lng: 90.4303,
  },
  {
    id: 'vth-cvasu',
    shortName: 'CVASU',
    nameEn: 'S.A. Quaderi Teaching Veterinary Hospital, Chattogram Veterinary and Animal Sciences University',
    nameBn: 'এস.এ. কাদেরী টিচিং ভেটেরিনারি হাসপাতাল, চট্টগ্রাম ভেটেরিনারি ও এনিম্যাল সায়েন্সেস বিশ্ববিদ্যালয়',
    district: 'Chattogram',
    upazila: '',
    lat: 22.3628,
    lng: 91.8044,
  },
  {
    id: 'vth-ru',
    shortName: 'RU',
    nameEn: 'Faculty of Veterinary & Animal Sciences Clinic, University of Rajshahi',
    nameBn: 'ভেটেরিনারি ও এনিম্যাল সায়েন্সেস অনুষদ ক্লিনিক, রাজশাহী বিশ্ববিদ্যালয়',
    district: 'Rajshahi',
    upazila: 'Paba',
    lat: 24.3713,
    lng: 88.6422,
  },
  {
    id: 'vth-sau',
    shortName: 'SAU',
    nameEn: 'Faculty of Animal Science & Veterinary Medicine Clinic, Sher-e-Bangla Agricultural University',
    nameBn: 'এনিম্যাল সায়েন্স ও ভেটেরিনারি মেডিসিন অনুষদ ক্লিনিক, শেরেবাংলা কৃষি বিশ্ববিদ্যালয়',
    district: 'Dhaka',
    upazila: '',
    lat: 23.772,
    lng: 90.3755,
  },
  {
    id: 'vth-pstu',
    shortName: 'PSTU',
    nameEn: 'Faculty of Animal Science & Veterinary Medicine Clinic, Patuakhali Science and Technology University',
    nameBn: 'এনিম্যাল সায়েন্স ও ভেটেরিনারি মেডিসিন অনুষদ ক্লিনিক, পটুয়াখালী বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়',
    district: 'Patuakhali',
    upazila: 'Dumki',
    lat: 22.4646,
    lng: 90.3881,
  },
  {
    id: 'vth-gau',
    shortName: 'GAU',
    nameEn: 'Faculty of Veterinary Medicine & Animal Science Clinic, Gazipur Agricultural University',
    nameBn: 'ভেটেরিনারি মেডিসিন ও এনিম্যাল সায়েন্স অনুষদ ক্লিনিক, গাজীপুর কৃষি বিশ্ববিদ্যালয়',
    district: 'Gazipur',
    upazila: 'Gazipur Sadar',
    lat: 24.0359,
    lng: 90.3961,
  },
  {
    id: 'vth-hstu',
    shortName: 'HSTU',
    nameEn: 'Faculty of Veterinary & Animal Science Clinic, Hajee Mohammad Danesh Science & Technology University',
    nameBn: 'ভেটেরিনারি ও এনিম্যাল সায়েন্স অনুষদ ক্লিনিক, হাজী মোহাম্মদ দানেশ বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়',
    district: 'Dinajpur',
    upazila: 'Dinajpur Sadar',
    lat: 25.6963,
    lng: 88.6524,
  },
  {
    id: 'vth-just',
    shortName: 'JUST',
    nameEn: 'Animal Science & Veterinary Medicine Clinic, Jashore University of Science & Technology',
    nameBn: 'এনিম্যাল সায়েন্স ও ভেটেরিনারি মেডিসিন ক্লিনিক, যশোর বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়',
    district: 'Jashore',
    upazila: 'Jashore Sadar',
    lat: 23.2333,
    lng: 89.1252,
  },
  {
    id: 'vth-sylau',
    shortName: 'SAU-Sylhet',
    nameEn: 'Faculty of Veterinary, Animal & Biomedical Sciences Clinic, Sylhet Agricultural University',
    nameBn: 'ভেটেরিনারি, এনিম্যাল ও বায়োমেডিক্যাল সায়েন্সেস অনুষদ ক্লিনিক, সিলেট কৃষি বিশ্ববিদ্যালয়',
    district: 'Sylhet',
    upazila: 'Sylhet Sadar',
    lat: 24.9109,
    lng: 91.9018,
  },
]

/** Curated DLS directory entries that the university list above already covers. */
export const CURATED_ENTRIES_COVERED_BY_UNIVERSITIES = new Set([
  'mymensingh-bau-vth',
  'chattogram-cvasu',
  'dinajpur-hstu',
])
