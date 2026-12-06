import { describe, it, expect } from 'vitest';
import { matchSymptomTopic, resolveTopicKey, SYMPTOM_TOPICS } from '../lib/symptomTopics.js';
import { composeDeterministicResponse } from '../lib/responder.js';
import { t } from '../lib/i18n/index.js';
import enCatalog from '../lib/i18n/catalog/en.json' with { type: 'json' };
import hiCatalog from '../lib/i18n/catalog/hi.json' with { type: 'json' };
import teCatalog from '../lib/i18n/catalog/te.json' with { type: 'json' };

/** Mimics the responder call shape with a given routed intent/confidence. */
function compose(userMessage, { intent = 'symptom_general_open', confidence = 0.14, profile = {}, riskLevel = 'low' } = {}) {
  return composeDeterministicResponse({
    routed: { intent, confidence, language: profile.locale || 'en', urgency: 'routine' },
    userMessage,
    userName: 'Asha',
    session: { profile },
    safety: { riskLevel, redFlags: [], advice: [], reasons: [] },
  });
}

describe('Symptom topic matcher (lib/symptomTopics.js)', () => {
  it('identifies the complaint the user literally named', () => {
    expect(matchSymptomTopic('I am having a cold, what should I do ?').id).toBe('cold_cough');
    expect(matchSymptomTopic('I have burning when I pee').id).toBe('urinary_burning');
    expect(matchSymptomTopic('my feet are swelling a lot').id).toBe('swelling_legs');
    expect(matchSymptomTopic('I feel like vomiting every morning').id).toBe('nausea_vomiting');
    expect(matchSymptomTopic("I can't sleep at night").id).toBe('sleep_trouble');
    expect(matchSymptomTopic('I have loose motions since yesterday').id).toBe('diarrhea');
  });

  it('matches Telugu script, Hindi script and romanized spellings alike', () => {
    expect(matchSymptomTopic('నాకు దగ్గు మరియు జలుబు ఉంది').id).toBe('cold_cough');
    expect(matchSymptomTopic('मुझे सर्दी और खांसी है').id).toBe('cold_cough');
    expect(matchSymptomTopic('naaku jalubu ga undi').id).toBe('cold_cough');
    expect(matchSymptomTopic('kamar dard ho raha hai').id).toBe('back_body_pain');
    expect(matchSymptomTopic('पेशाब में जलन है').id).toBe('urinary_burning');
  });

  it('returns null when no complaint is named', () => {
    expect(matchSymptomTopic('hi')).toBeNull();
    expect(matchSymptomTopic('what is the temperature today')).toBeNull();
    expect(matchSymptomTopic('nearest hospital with labour room')).toBeNull();
    expect(matchSymptomTopic('')).toBeNull();
    expect(matchSymptomTopic(null)).toBeNull();
  });

  it('respects word boundaries so terms do not fire inside other words', () => {
    // "cold" must not match "scolded"; "uti" must not match "routine".
    expect(matchSymptomTopic('my mother scolded me')).toBeNull();
    expect(matchSymptomTopic('this is a routine checkup')).toBeNull();
  });

  it('routes infants to the dedicated string where adult advice would be unsafe', () => {
    const cold = matchSymptomTopic('my baby has cold and cough');
    expect(resolveTopicKey(cold, { subjectType: 'infant', childAgeMonths: 4 })).toBe('symptom_topic_cold_cough_infant');
    expect(resolveTopicKey(cold, { subjectType: 'pregnant_person' })).toBe('symptom_topic_cold_cough');

    const loose = matchSymptomTopic('my baby has loose motions');
    expect(resolveTopicKey(loose, { subjectType: 'infant', childAgeMonths: 4 })).toBe('symptom_topic_diarrhea_infant');
  });

  it('every topic resolves to a real string in every supported locale', () => {
    for (const topic of SYMPTOM_TOPICS) {
      for (const key of [topic.key, topic.infantKey].filter(Boolean)) {
        for (const locale of ['en', 'hi', 'te']) {
          const text = t(key, locale);
          expect(text, `${key} @ ${locale}`).not.toBe(key);
          expect(text.length, `${key} @ ${locale}`).toBeGreaterThan(40);
        }
      }
    }
  });

  it('keeps en/hi/te catalogs at full key parity', () => {
    const enKeys = Object.keys(enCatalog).filter((k) => k !== '_meta');
    for (const [name, cat] of [['hi', hiCatalog], ['te', teCatalog]]) {
      const missing = enKeys.filter((k) => !(k in cat));
      expect(missing, `${name} is missing keys`).toEqual([]);
    }
  });
});

describe('Responder situation-awareness (regression for identical generic replies)', () => {
  it('gives different answers to different complaints', () => {
    const cold = compose('I am having a cold, what should I do ?');
    const urine = compose('I have burning when I pee');
    const swelling = compose('my feet are swelling a lot', { intent: 'weather_now_24h' });

    expect(cold).not.toBe(urine);
    expect(cold).not.toBe(swelling);
    expect(urine).not.toBe(swelling);
  });

  it('answers the two real reported messages with cold-and-cough guidance, not a catch-all', () => {
    // Both of these previously produced byte-identical generic text.
    const a = compose('I am having a cold, what should I do ?', { intent: 'symptom_pregnancy' });
    const b = compose('Due to sudden rain and climate change, I got a common cold and cough.', { intent: 'symptom_infant_child' });

    for (const reply of [a, b]) {
      expect(reply).toContain('Cold, Cough');
      expect(reply.toLowerCase()).toMatch(/steam|gargle/);
      // The old catch-all talked about strain and cold compresses for swelling.
      expect(reply).not.toContain('strain on the affected area');
    }
  });

  it('rescues a symptom misrouted to an unrelated low-confidence intent', () => {
    // "my feet are swelling a lot" classified weather_now_24h at 0.14 previously
    // answered a possible pre-eclampsia sign with a request for a location pin.
    const reply = compose('my feet are swelling a lot', { intent: 'weather_now_24h', confidence: 0.14 });
    expect(reply).toContain('Swelling');
    expect(reply).toMatch(/pre-eclampsia/i);
    expect(reply).not.toMatch(/location pin/i);
  });

  it('does not hijack confident weather or facility requests', () => {
    expect(compose('what is the temperature today', { intent: 'weather_now_24h', confidence: 0.91 }))
      .not.toContain('Cold, Cough');
    expect(compose('nearest hospital with labour room, I have fever', { intent: 'facility_hospital_labour', confidence: 0.96 }))
      .not.toContain('Clinical Fever Management');
  });

  it('never gives a baby honey, cough syrup or plain water', () => {
    const reply = compose('my baby has cold and cough', {
      intent: 'symptom_infant_child', profile: { subjectType: 'infant', childAgeMonths: 4 },
    });
    expect(reply).toMatch(/Never give honey under 1 year/i);
    expect(reply).toMatch(/No plain water under 6 months/i);
    // The adult string recommends honey; it must not reach an infant caregiver.
    expect(reply).not.toMatch(/Honey in warm water soothes/i);
  });

  it('still returns real guidance when the router alone cries emergency', () => {
    // routed.urgency used to short-circuit into an empty safety wrapper, which
    // at low risk emitted nothing but the disclaimer line.
    const reply = composeDeterministicResponse({
      routed: { intent: 'symptom_infant_child', confidence: 0.24, language: 'en', urgency: 'emergency_signal' },
      userMessage: 'my baby has loose motions',
      userName: 'Asha',
      session: { profile: { subjectType: 'infant', childAgeMonths: 4 } },
      safety: { riskLevel: 'low' },
    });
    expect(reply).toContain('ORS');
    expect(reply.length).toBeGreaterThan(200);
  });

  it('lets SafetyCore still suppress the composed answer at emergency risk', () => {
    const reply = compose('I am having a cold', { riskLevel: 'emergency' });
    expect(reply).not.toContain('Cold, Cough');
  });

  it('asks what is actually wrong when no complaint is recognised', () => {
    const reply = compose('I am not feeling well');
    expect(reply).toMatch(/what exactly are you feeling/i);
    expect(reply).toMatch(/since when/i);
  });
});
