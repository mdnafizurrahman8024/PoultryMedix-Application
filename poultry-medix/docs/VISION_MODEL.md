# Photo model v3 (30 December 2026)

A screening aid, not a diagnosis. The app uses it only after the AI photo check. From 80% it names the disease and the AI explains it from the book; alone it gives "possible", never "likely".

| | |
|---|---|
| Network | MobileNetV2 0.5, 224 × 224, 10 classes, 2.76 MB, runs offline on web and phone |
| Files | web `public/models/vision/ops.json` + `ops-weights.bin`; phone `assets/models/poultry_vision_*` (same bytes) |
| Classes | coccidiosis, Newcastle, salmonellosis, healthy droppings, healthy bird, fowlpox, bumblefoot, infectious coryza, not poultry, other or unclear problem |
| Start weights | v2, which began from timm `mobilenetv2_050.lamb_in1k` (ImageNet), Apache-2.0 |
| Teacher | DINOv2-small + DINOv2-base, Apache-2.0: their answers on the training photos (made by copies that had not seen them) guided the small model |
| Rules in the app | a disease needs 80% (60 to 79% counts only together with a typical sign, see "Who decides"), "healthy" 93%; "not poultry" and "other or unclear problem" make no claim |
| Code | `scripts/vision/` |

## Photos (8,187 listed for training, folder `MLT`)

| Class | Hand-picked | Added |
|---|---|---|
| Coccidiosis | 330 | 640 farm |
| Newcastle | 339 | 143 farm |
| Salmonellosis | 340 | 1,140 farm |
| Healthy droppings | 352 | 940 farm |
| Healthy bird | 634 (327 of them ducks) + 263 ducks again | 198 heads, 190 whole birds and 94 feet (iNaturalist, CC0 / CC BY) |
| Fowlpox | 340 | – |
| Bumblefoot | 408 | – |
| Coryza | 340 | 139 (Roboflow export) |
| Not poultry | – | 1,100 (Open Images V7, CC BY 2.0) + 55 chicken feet sold as food (Wikimedia) |
| Other or unclear problem | – | 202: organs 102, "Avian" folder 46, CRD 36, avian influenza 18 |

Droppings come from Machuve et al., Tanzania, CC BY 4.0: files named `pcr…` were confirmed by PCR (doi 10.5281/zenodo.5801834); the others are farm labels (doi 10.5281/zenodo.4628934). The sick-bird photos (screenshots, Roboflow, web) have **no laboratory confirmation and often no stated licence**. Sources of the added photos: `extra_sources_v3.csv` in `MLT`.

## Test: v2 and v3 on the same photos, none used in training

Right class on top. v3 was chosen on one half of the photos and confirmed on the other. Both models with the app's own rules.

| Photos | n | v2 | v3 |
|---|---|---|---|
| Coccidiosis, farm | 296 | 98.6% | 99.0% |
| Newcastle, farm | 62 | 71.0% | 75.8% |
| Salmonellosis, farm | 287 | 83.3% | 86.4% |
| Healthy droppings, farm | 300 | 95.0% | 95.0% |
| Coryza | 76 | 85.5% | 77.6% |
| Healthy bird heads | 115 | 96.5% | 87.8% |
| Healthy birds, Open Images | 27 | 88.9% | 77.8% |
| Healthy birds, iNaturalist | 104 | 73.1% | 93.3% |
| Healthy feet, iNaturalist | 33 | 36.4% | 97.0% |
| Healthy feet, Wikimedia | 15 | 0% | 40.0% |
| Fowlpox, Evet-Africa | 16 | 56.2% | 56.2% |
| Not poultry | 324 | 97.8% | 82.1% (most of the rest: "other", also no claim) |
| Mean of the 12 | | 73.5% | 80.7% |
| **Diseases the model was never taught** (434): a wrong disease named with confidence | | 25.8% | 7.8% |
| the same photos called healthy with confidence | | 6.0% | 1.6% |
| Any confident wrong answer (2,189 photos) | | 9.6% | 3.2% |
| Sick photos called healthy with confidence (1,271) | | 3.8% | 1.0% |

Ducks, a separate check: 100 iNaturalist photos of farm and Muscovy ducks (CC0 / CC BY). "Healthy bird" came first in 39 (v2) and 85 (v3); no confident disease name from v3 (v2: 2). A first duck test with photos from the `Duck` folder was thrown away, because the same photos were also in the training folder `HEALTHY CHICKEN ok`.

## Fowlpox: a second training that was not used, and a closer look (31 December 2026)

A photo of a caged white hen with fowlpox got "other" from v3 (fowlpox 24%); the old Teachable Machine model called it avian influenza 100%. Cut to the head, v3 says fowlpox 78%. The 340 fowlpox photos were still in v3; they are nearly all close-ups, and only 292 are different pictures.

**New photos.** 392 photos openly shown on Roboflow Universe (seven projects, CC BY 4.0 as stated by the uploaders, no laboratory confirmation). 240 were already in the folder. After doubles and wrong pictures were taken out by eye, 51 went to training and 21 were kept for testing (`extra_sources_v4.csv` in `MLT`).

**Two new models, both rejected.** Same unseen photos, same rules:

| | v3 (kept) | v4 | v5 (gentler) |
|---|---|---|---|
| Fowlpox first, Roboflow (21) | 76% | 100% | 100% |
| Fowlpox first, Evet-Africa (16) | 56% | 62% | 56% |
| Healthy bird heads right (115) | 88% | 80% | 80% |
| "Healthy" said with confidence, healthy birds | 42% | 16% | 33% |
| Mean of the 12 sets | 80.7% | 77.6% | 78.7% |

The 21 come from the same project as some of the new training photos, so their 100% flatters v4 and v5.

**The closer look (in both apps).** When the first look gives fowlpox at least 15% and nothing reaches 80%, v3 also looks at five smaller squares of the photo; the best one is used from 60%: 80% or more is sure, 60 to 79% counts only with a typical sign. Web `src/lib/closerLook.js`, phone `lib/ml/triage_service.dart`. Measured on 943 photos v3 had not seen:

| Fowlpox named with confidence | One look | With the closer look |
|---|---|---|
| Fowlpox photos (37) | 12 | 21 |
| Healthy birds (364) | 0 | 2 |
| Coryza (76) | 0 | 0 |
| Other sick birds (466) | 1 | 3 |

The 15% was chosen on these same photos, so expect a little less on new ones. The caged hen reaches 69%: with the scabs the AI sees, that is now "likely".

## Who decides (changed 31 December 2026)

The AI check is the gatekeeper, the photo model names the disease, and the AI explains that name from the book. Fixed rules in `decideDifferentials()`:

| | Result |
|---|---|
| Model sure (80%+), or leaning (60%+), and a sign typical for that disease by itself is seen or written (fowlpox: scabs or mouth plaques; coccidiosis: bloody droppings), and the AI does not doubt it | likely |
| Model sure, two matching signs, one of them a key sign, and the AI does not doubt it | likely |
| Model sure, nothing else | possible |
| Model leaning, nothing else | not counted |

Whole route on 66 photos, photo only, free Gemini key (37 fowlpox photos; the other 28 were mostly **picked because the model leans to fowlpox**, so they are harder than real use):

| Fowlpox called "likely" | Before | After, from 50% | After, from 60% (used) |
|---|---|---|---|
| Fowlpox photos (37) | 0 | 28 | 25 |
| The caged hen | no | yes | yes |
| Healthy (12) | 0 | 1 | 1 |
| Coryza (7) | 0 | 2 (one bird) | 0 |
| Other sick birds (9) | 0 | 1 | 1 |

The 60% column is worked out from the 50% run, and the bar was chosen on these photos, so expect a little less on new ones. In both wrong cases the AI also saw scabs: a dark, sharpened comb and a black dry comb. A black comb can be frostbite or avian influenza, so "likely" is still not a diagnosis.

The price of letting the model name a disease alone ("possible"): of 300 healthy droppings v3 surely names Newcastle in 4 and coccidiosis in 1. Newcastle also brings the "report it" warning. Of 29 avian influenza photos it surely says coryza in 5.

## Photo, signs, or both
50 cases were written from open-access papers (`scripts/vision/combined/cases.mjs`): the signs the paper gives, in farmer words. 43 of them were paired with an unseen photo of the same disease, **not of the same flock**, and sent through the app's own route with AI.

| 43 cases | Photo only | Signs only | Photo + signs |
|---|---|---|---|
| The right disease is in the app's list | 12 | 35 | **41** |
| The right disease comes first | 10 | 28 | 29 |
| Right, and called "likely" | 0 | 6 | 12 |
| Wrong, but called "likely" | 0 | 2 | 1 |

- In the list: 6 cases gained by the photo, none lost (exact McNemar p = 0.03). First place: no real difference.
- The sign match without any AI had the right disease in the list for 39 and first for 31, with a longer list (3.0 diseases on average; photo + signs 2.3).
- The gain comes from the photo as a whole: the AI's look at it and this model together. Their shares were not measured apart. Small numbers, and AI answers vary a little from run to run.

## Limits

- **v3 says less**: healthy heads are confirmed in only 13% (v2: 79%) and coryza in 54% (v2: 70%); it answers "not sure" more often instead.
- **Healthy soles**: 29 soles scored by the authors of open papers (CC BY; Zenodo 7427121, 18459591, 582820; PMC7597859, PMC13463213, PMC4494451, PMC5447359, PMC5981281; some are turkeys). v3 called 18 of 19 ulcers bumblefoot, **and also 9 of 10 healthy soles** (7 with confidence; v2: 9). It learned "underside of a foot", not the wound. About 700 more open papers gave only a few usable healthy soles, too few to train on. The whole app does better on the same 29 photos without the model's word: the AI check and the rules named bumblefoot as possible for 17 of 19 ulcers and 2 of 10 healthy soles; 7 healthy ones (mostly cut feet) were refused and a new photo asked for. The healthy feet it did learn are of standing birds; on Wikimedia feet v3 still said bumblefoot or another disease with confidence for 3 of 15.
- **Bumblefoot is switched off in the app** (`MODEL_SCOPE` in `src/lib/dxPipeline.js`): see the soles below. Fowlpox has only 16 independent photos.
- Avian influenza: of 29 photos v3 still named another disease with confidence for 5 and said healthy for 2. No photo can confirm or exclude it: a laboratory must.
- Newcastle: 12 of 62 were taken for healthy droppings.
- The confidence scale (0.74) was set on half of the test photos.
- Test droppings come from the same Tanzanian project as the training photos. **No Bangladeshi farm photos have been tested**, so none of these numbers is a field accuracy. 30–50 new photos per class are needed for that.

## Which Gemini model reasons, and how fast (30 December 2026)

The same 43 published cases, photo + signs, whole route, through the team's Vertex AI key, four at a time.
Without PubMed and book-passage lookups, so the app adds a little time for those and for the upload.

| Reasoning model | Middle time | 9 of 10 within | Right disease in the list | Right disease first | Right and "likely" | Wrong "likely" |
|---|---|---|---|---|---|---|
| `gemini-3.1-flash-lite` (used first now) | 4.3 s | 5.2 s | 42 | 26 | 9 | 0 |
| `gemini-3.8-flash`, low thinking | 9.5 s | 11.4 s | 42 | 32 | 22 | 4 |

With its normal thinking `gemini-3.8-flash` took 25 s for one real check in the app. The fast model is more careful: it says
"possible" more often and was never wrong with "likely" here. The bigger model puts the right disease first more often.
