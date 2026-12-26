/**
 * Antibiotic stewardship: how important each antibiotic is for treating people, from a published
 * list and never guessed. Android has the same table (lib/features/rxscan/stewardship.dart).
 *
 * Source: WHO List of Medically Important Antimicrobials (2024), tables 1 and 3, printed pages
 * 12-13 and 16-24. It covers antibiotics given to animals, unlike the AWaRe list, which is for
 * prescribing to people and leaves out animal-only medicines such as tylosin and enrofloxacin.
 */
export const MIA_TIERS = ['HPCIA', 'CIA', 'HIA', 'IA']

const MIA_NAMES = {
  HPCIA: 'ceftiofur cefquinome cefotaxime ceftriaxone cefixime cefovecin ciprofloxacin danofloxacin enrofloxacin flumequine levofloxacin marbofloxacin moxifloxacin norfloxacin ofloxacin pefloxacin colistin polymyxin fosfomycin'.split(' '),
  CIA: 'amikacin apramycin framycetin gentamicin kanamycin neomycin paromomycin streptomycin tobramycin rifampicin azithromycin clarithromycin erythromycin gamithromycin josamycin kitasamycin spiramycin tildipirosin tilmicosin tulathromycin tylosin tylvalosin'.split(' '),
  HIA: 'chloramphenicol florfenicol thiamphenicol cefalexin cefazolin cefadroxil cefuroxime clindamycin lincomycin pirlimycin metronidazole ronidazole tinidazole amoxicillin ampicillin cloxacillin oxacillin benzylpenicillin phenoxymethylpenicillin virginiamycin pristinamycin sulfachlorpyridazine sulfadiazine sulfadimethoxine sulfadimidine sulfamerazine sulfamethazine sulfamethoxazole sulfaquinoxaline sulfathiazole trimethoprim ormetoprim chlortetracycline doxycycline oxytetracycline tetracycline'.split(' '),
  IA: 'spectinomycin bacitracin enramycin furaltadone furazolidone nitrofural nitrofurantoin nitrofuran tiamulin valnemulin'.split(' '),
}

export const STEWARD_SOURCES = [
  { label: 'WHO MIA List 2024', url: 'https://cdn.who.int/media/docs/default-source/gcp/who-mia-list-2024-lv.pdf' },
  { label: 'WOAH List 2025', url: 'https://www.woah.org/app/uploads/2021/06/202501-en-woah-trd-list.pdf' },
  { label: 'WOAH Code 6.10', url: 'https://www.woah.org/fileadmin/Home/eng/Health_standards/tahc/2023/en_chapitre_antibio_use.htm' },
  { label: 'WOAH farmer poster', url: 'https://www.woah.org/app/uploads/2021/03/en-posterpoule-el.pdf' },
  { label: 'WHO 2017', url: 'https://www.who.int/news/item/07-11-2017-stop-using-antibiotics-in-healthy-animals-to-prevent-the-spread-of-antibiotic-resistance' },
]

/** WHO's group for a generic name (combinations: the most important part), or '' when not on the list. */
export function miaTier(genericName) {
  const name = String(genericName || '').toLowerCase().replace(/sulpha/g, 'sulfa').replace(/amoxycillin/g, 'amoxicillin')
  return MIA_TIERS.find((tier) => MIA_NAMES[tier].some((item) => name.includes(item))) || ''
}

/** The most important group among a checked medicine's antibiotics, or '' when it has none. */
export function medicineTier(drug) {
  const names = (drug?.antimicrobials || []).map((item) => item.genericName).concat(drug?.genericNames || [])
  const tiers = names.map(miaTier)
  return MIA_TIERS.find((tier) => tiers.includes(tier)) || ''
}

const words = (text) => new Set(text.split(' '))
const SUPPLEMENT_WORDS = words('vitamin vitamins vit multivitamin multivitamins calcium phosphorus electrolyte electrolytes mineral minerals zinc selenium iron glucose dextrose probiotic probiotics prebiotic prebiotics amino methionine lysine biotin saline ors folic niacin riboflavin thiamine choline carnitine betaine ascorbic tocopherol ভিটামিন ভিতামিন ভাইটামিন মাল্টিভিটামিন ক্যালসিয়াম ফসফরাস ইলেক্ট্রোলাইট মিনারেল জিংক জিঙ্ক সেলেনিয়াম গ্লুকোজ প্রোবায়োটিক স্যালাইন মেথিওনিন লাইসিন')
const SUPPLEMENT_FILLERS = words('a b c d e k h ad ade ad3e d3 k3 b1 b2 b3 b6 b12 complex acid acids and with chloride phosphate carbonate sulfate sulphate powder liquid oral solution water soluble mg ml gm g iu kg সি ডি ই কে এ বি কমপ্লেক্স এসিড অ্যাসিড ও')

/**
 * A plain vitamin / mineral / electrolyte name such as "Vitamin C" or "Zinc sulfate 20 mg". Every
 * word has to be known: a brand, or anything else in the name, could hide an antibiotic.
 */
export function isSupplementName(name) {
  const parts = String(name || '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((part) => part && !/^\p{N}+(mg|ml|gm|g|kg|iu)?$/u.test(part))
  return parts.some((part) => SUPPLEMENT_WORDS.has(part)) && parts.every((part) => SUPPLEMENT_WORDS.has(part) || SUPPLEMENT_FILLERS.has(part))
}
