/**
 * ==============================================================================
 * Dayli AI — Deterministic Symptom Topic Matcher
 * ==============================================================================
 * The intent router is a probabilistic classifier whose confidence on real
 * WhatsApp phrasings sits well below the 0.50 narrow-intent threshold ("I am
 * having a cold, what should I do?" scores ~0.14). Every such message collapsed
 * into a single catch-all template, so unrelated complaints received identical,
 * generic replies.
 *
 * This module answers a narrower, far more reliable question than the router:
 * "which complaint did the user literally name?" It is a lexical matcher over
 * English, romanized Indian-language, Telugu-script and Hindi-script spellings,
 * so it works regardless of which script the user types in and regardless of
 * router confidence.
 *
 * Clinical rules:
 *   - SafetyCore stays authoritative. Emergency/High risk is short-circuited by
 *     the responder BEFORE this matcher is ever consulted.
 *   - No medication names and no dosing, ever. Guidance defers to a clinician.
 *   - Infant-specific guidance is a separate string where adult advice would be
 *     unsafe for a baby (honey under 1 year, plain water under 6 months).
 */

/**
 * Topic definitions.
 *
 * `key`      catalog string used for adults / pregnant & postpartum users.
 * `infantKey` catalog string used when the subject is an infant or child.
 *             Only defined where adult advice would be actively unsafe.
 * `priority` tie-breaker when several topics match equally; higher wins, so a
 *            potentially serious complaint beats an incidental mention.
 * `terms`    lexical variants. ASCII terms match on word boundaries to avoid
 *            false positives inside longer words; non-ASCII terms (Telugu,
 *            Devanagari) match as substrings because those scripts agglutinate.
 */
export const SYMPTOM_TOPICS = [
  {
    id: 'breathlessness',
    key: 'symptom_topic_breathlessness',
    priority: 90,
    terms: [
      'breathless', 'short of breath', 'shortness of breath', 'cannot breathe', "can't breathe",
      'hard to breathe', 'difficulty breathing', 'trouble breathing', 'breathing problem',
      'wheezing', 'wheeze', 'chest tight', 'tightness in chest', 'out of breath',
      'saans phoolna', 'saans phool', 'saans lene mein takleef', 'dam ghutna',
      'oopiri', 'opiri andadam ledu', 'oopiri andatam ledu', 'aayasam', 'ayasam',
      'ఊపిరి', 'శ్వాస', 'ఆయాసం', 'దమ్ము',
      'सांस फूल', 'साँस फूल', 'सांस लेने में', 'साँस लेने में', 'दम घुट',
    ],
  },
  {
    id: 'urinary_burning',
    key: 'symptom_topic_urinary_burning',
    priority: 80,
    terms: [
      'burning urine', 'burning urination', 'burning when i pee', 'burning while peeing',
      'burns when i pee', 'painful urination', 'pain while urinating', 'pain when i pee',
      'urine infection', 'urinary infection', 'uti', 'frequent urination', 'burning sensation while passing urine',
      'peshab mein jalan', 'peshab jalan', 'peshaab jalan', 'mutra', 'moothram',
      'mutra visarjana', 'moothra manta',
      'మూత్ర', 'మూత్రం', 'మూత్రవిసర్జన',
      'पेशाब में जलन', 'पेशाब करते', 'मूत्र संक्रमण', 'पेशाब में दर्द',
    ],
  },
  {
    id: 'dizziness',
    key: 'symptom_topic_dizziness',
    priority: 75,
    terms: [
      'dizzy', 'dizziness', 'giddy', 'giddiness', 'light headed', 'lightheaded',
      'light-headed', 'vertigo', 'feel faint', 'feeling faint', 'blackout', 'black out',
      'chakkar', 'chakar aana', 'chakkar aa',
      'talatippu', 'thala tirugu', 'kallu tirugu', 'maikam',
      'కళ్ళు తిరుగు', 'తల తిరుగు', 'మైకం',
      'चक्कर', 'सिर घूम', 'बेहोशी',
    ],
  },
  {
    id: 'swelling_legs',
    key: 'symptom_topic_swelling_legs',
    priority: 70,
    terms: [
      'swelling', 'swollen feet', 'swollen legs', 'swollen ankles', 'swollen hands',
      'swollen face', 'puffy feet', 'puffiness', 'oedema', 'edema', 'feet are swelling',
      'sujan', 'pairon mein sujan', 'pair sooj',
      'kalla vapu', 'padala vapu', 'vaapu',
      'వాపు', 'వాచి', 'కాళ్ళ వాపు',
      'सूजन', 'सूज ', 'पैरों में सूज',
    ],
  },
  {
    id: 'diarrhea',
    key: 'symptom_topic_diarrhea',
    infantKey: 'symptom_topic_diarrhea_infant',
    priority: 65,
    terms: [
      'diarrhea', 'diarrhoea', 'loose motion', 'loose motions', 'loose stool', 'loose stools',
      'watery stool', 'watery stools', 'watery motion', 'dysentery', 'passing water like stool',
      'dast', 'patli tatti', 'patle dast',
      'virechanalu', 'viredhi', 'neella virechanalu', 'motions avutunnayi',
      'విరేచన', 'అతిసార', 'నీళ్ల విరేచ',
      'दस्त', 'पतले दस्त', 'लूज मोशन', 'अतिसार',
    ],
  },
  {
    id: 'cold_cough',
    key: 'symptom_topic_cold_cough',
    infantKey: 'symptom_topic_cold_cough_infant',
    priority: 60,
    terms: [
      'cold', 'common cold', 'cough', 'coughing', 'sore throat', 'throat pain',
      'throat is paining', 'runny nose', 'running nose', 'blocked nose', 'stuffy nose',
      'nose block', 'sneezing', 'sneeze', 'congestion', 'chest congestion', 'phlegm',
      'mucus', 'flu', 'influenza', 'catarrh',
      'sardi', 'sardhi', 'zukam', 'jukam', 'khansi', 'khaansi', 'khasi', 'gala kharab',
      'gale mein dard',
      'jalubu', 'jalubhu', 'daggu', 'dagu', 'gontu noppi', 'kapham', 'mukku karutondi',
      'జలుబు', 'దగ్గు', 'గొంతు నొప్పి', 'ముక్కు కార', 'తుమ్ము', 'కఫం',
      'सर्दी', 'जुकाम', 'ज़ुकाम', 'खांसी', 'खाँसी', 'गला खराब', 'गले में दर्द',
      'नाक बह', 'छींक', 'बलगम',
    ],
  },
  {
    id: 'nausea_vomiting',
    key: 'symptom_topic_nausea_vomiting',
    priority: 55,
    terms: [
      'vomit', 'vomiting', 'vomited', 'throwing up', 'throw up', 'nausea', 'nauseous',
      'nauseated', 'queasy', 'morning sickness', 'feel like vomiting', 'retching',
      'ulti', 'ultee', 'jee michlana', 'matli', 'ji michal',
      'vaanthi', 'vanthi', 'vanthulu', 'vikaram', 'kadupulo tippu',
      'వాంతి', 'వాంతు', 'వికార', 'కడుపులో తిప్పు',
      'उल्टी', 'मतली', 'जी मिचला', 'उबकाई',
    ],
  },
  {
    id: 'acidity_heartburn',
    key: 'symptom_topic_acidity_heartburn',
    priority: 50,
    terms: [
      'acidity', 'heartburn', 'acid reflux', 'reflux', 'burning in chest', 'chest burning',
      'burning in my chest', 'gas problem', 'bloating', 'bloated', 'indigestion',
      'sour burp', 'belching', 'gastric',
      'pitta', 'chaati mein jalan', 'seene mein jalan', 'gas ki problem',
      'gundelo manta', 'kadupu uba', 'asiditi',
      'ఎసిడిటీ', 'గుండెల్లో మంట', 'గ్యాస్', 'అజీర్ణ', 'కడుపు ఉబ్బ',
      'एसिडिटी', 'सीने में जलन', 'गैस', 'अपच', 'खट्टी डकार',
    ],
  },
  {
    id: 'constipation',
    key: 'symptom_topic_constipation',
    priority: 45,
    terms: [
      'constipation', 'constipated', 'hard stool', 'hard stools', 'cannot pass stool',
      "can't pass stool", 'not passing stool', 'straining to pass', 'piles', 'hemorrhoid',
      'haemorrhoid', 'fissure',
      'kabz', 'kabaj', 'kabziyat', 'bawasir', 'bawaseer',
      'malabaddhakam', 'malabaddakam', 'molalu',
      'మలబద్ధ', 'మలబంధ', 'మొలలు',
      'कब्ज', 'कब्ज़', 'बवासीर', 'मल सख्त',
    ],
  },
  {
    id: 'back_body_pain',
    key: 'symptom_topic_back_body_pain',
    priority: 40,
    terms: [
      'back pain', 'backache', 'back ache', 'waist pain', 'lower back', 'body pain',
      'body ache', 'bodyache', 'body pains', 'muscle pain', 'joint pain', 'leg pain',
      'legs are paining', 'cramps', 'cramp', 'leg cramps',
      'kamar dard', 'badan dard', 'peeth dard', 'pair dard', 'ainthan',
      'nadumu noppi', 'vollu noppulu', 'ollu noppulu', 'kalla noppi', 'timmiri',
      'నడుము నొప్పి', 'వీపు నొప్పి', 'ఒళ్ళు నొప్పు', 'కాళ్ళ నొప్పి', 'తిమ్మిరి',
      'कमर दर्द', 'पीठ दर्द', 'बदन दर्द', 'शरीर दर्द', 'पैर दर्द', 'ऐंठन',
    ],
  },
  {
    id: 'skin_rash_itching',
    key: 'symptom_topic_skin_rash_itching',
    priority: 35,
    terms: [
      'rash', 'rashes', 'itching', 'itchy', 'itch', 'hives', 'red spots', 'skin infection',
      'boils', 'scratching', 'skin allergy', 'prickly heat',
      'khujli', 'khujali', 'daane', 'chakatte',
      'durada', 'daddurlu', 'chidumu',
      'దురద', 'దద్దుర్లు', 'చర్మం',
      'खुजली', 'दाने', 'चकत्ते', 'त्वचा पर',
    ],
  },
  {
    id: 'sleep_trouble',
    key: 'symptom_topic_sleep_trouble',
    priority: 30,
    terms: [
      'cannot sleep', "can't sleep", 'not sleeping', 'not able to sleep', 'unable to sleep',
      'insomnia', 'sleepless', 'trouble sleeping', 'no sleep', 'sleep problem',
      'neend nahi', 'nind nahi', 'neend nahin aa',
      'nidra ravadam ledu', 'nidra pattadam ledu', 'nidra ledu',
      'నిద్ర పట్ట', 'నిద్ర రావ', 'నిద్రలేమి',
      'नींद नहीं', 'नींद ना', 'अनिद्रा',
    ],
  },
  // Topics below reuse long-standing catalog strings rather than introducing new
  // copy, so that a misrouted message still lands on the right existing guidance.
  {
    id: 'fever',
    key: 'fever_guidance',
    priority: 85,
    terms: [
      'fever', 'temperature is high', 'high temperature', 'feverish', 'chills', 'shivering',
      'rigors', 'body is hot', 'burning up',
      'bukhar', 'bukhaar', 'thand lag',
      'jwaram', 'jwram', 'oti jwaram', 'చలి',
      'జ్వరం', 'జ్వర',
      'बुखार', 'ज्वर', 'ठंड लग',
    ],
  },
  {
    id: 'headache',
    key: 'adult_symptom_guidance',
    priority: 38,
    terms: [
      'headache', 'head ache', 'head is paining', 'head pain', 'migraine',
      'sir dard', 'sar dard', 'sir mein dard',
      'tala noppi', 'thala noppi',
      'తల నొప్పి', 'తలనొప్పి',
      'सिर दर्द', 'सरदर्द', 'सिरदर्द', 'माइग्रेन',
    ],
  },
];

const ASCII_ONLY = /^[\x00-\x7F]*$/;

/** Escapes a string for safe use inside a RegExp. */
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Lowercases and collapses punctuation/whitespace so that "cold," and "cold"
 * match identically. Non-Latin scripts are left untouched apart from spacing.
 */
function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[.,!?;:()"'`‘’“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pre-compiled matchers, built once at module load. */
const COMPILED = SYMPTOM_TOPICS.map((topic) => ({
  ...topic,
  matchers: topic.terms.map((term) => {
    // Terms pass through the same normalization as the message, so that an
    // apostrophe in "can't sleep" is handled identically on both sides.
    const lowered = normalize(term);
    if (ASCII_ONLY.test(lowered)) {
      // Word-boundary match: "cold" must not fire on "scolded".
      return { term: lowered, re: new RegExp(`(^|[^a-z0-9])${escapeRegExp(lowered)}([^a-z0-9]|$)`, 'i') };
    }
    return { term: lowered, re: null };
  }),
}));

/**
 * Finds the symptom topic a message most clearly names.
 *
 * @param {string} text Raw user message, any script.
 * @returns {{id:string, key:string, infantKey?:string, score:number, matched:string[]}|null}
 */
export function matchSymptomTopic(text) {
  const norm = normalize(text);
  if (!norm) return null;

  let best = null;

  for (const topic of COMPILED) {
    const matched = [];
    for (const m of topic.matchers) {
      const hit = m.re ? m.re.test(norm) : norm.includes(m.term);
      if (hit) matched.push(m.term);
    }
    if (!matched.length) continue;

    const candidate = { id: topic.id, key: topic.key, infantKey: topic.infantKey, score: matched.length, matched, priority: topic.priority };
    if (
      !best ||
      candidate.score > best.score ||
      (candidate.score === best.score && candidate.priority > best.priority)
    ) {
      best = candidate;
    }
  }

  if (!best) return null;
  return { id: best.id, key: best.key, infantKey: best.infantKey, score: best.score, matched: best.matched };
}

/**
 * Resolves the catalog key to use for a matched topic, given who the advice is
 * about. Infant/child subjects get the dedicated string where one exists,
 * because adult advice (honey, steam, salt-water gargle) is unsafe for a baby.
 *
 * @param {{key:string, infantKey?:string}} topic
 * @param {object} profile Session profile
 * @returns {string} Catalog key
 */
export function resolveTopicKey(topic, profile = {}) {
  if (!topic) return null;
  const isInfantOrChild =
    profile.subjectType === 'infant' ||
    profile.subjectType === 'child' ||
    (profile.childAgeMonths != null && profile.childAgeMonths < 144);
  if (isInfantOrChild && topic.infantKey) return topic.infantKey;
  return topic.key;
}
