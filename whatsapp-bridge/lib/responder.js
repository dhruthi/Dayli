/**
 * ==============================================================================
 * Dayli AI — Purpose-Built Deterministic Clinical & Climate Responder
 * ==============================================================================
 * Generates verified, culturally tailored clinical & climate replies across
 * English, Telugu, and Hindi without calling any commercial frontier LLM.
 *
 * Clinical & Ethical Rules:
 *   - SafetyCore is authoritative: Emergency & High risk cases always receive
 *     the mandatory clinical emergency instructions first.
 *   - Pediatric strict safety: Under 6 months, breastmilk/formula only — NEVER plain water.
 *   - No hallucinated facility names: Only verified OpenStreetMap / government directory clinics.
 *   - DPDP Act zero-PHI: No logging or echoing of sensitive patient identifiers.
 */

import { compose5DayOutlook, composeSimpleWeatherAdvice, compose24HourWeatherChangeAdvice, composeAppointmentWeatherAdvice } from './actionAdvisor.js';
import { formatLabourRoomWhatsAppBlock, findNearestReadyLabourRoom } from './labourRooms.js';
import { composeSafeResponse } from '../../shared/safetyCore.js';
import { matchSymptomTopic, resolveTopicKey } from './symptomTopics.js';
import { t, normalizeLocale } from './i18n/index.js';

/**
 * Builds a deterministic, localized response based on routed intent, clinical safety, and live data.
 *
 * @param {object} params
 * @param {object} params.routed Output of router.route()
 * @param {string} params.userMessage Original text
 * @param {string} params.userName User display name
 * @param {object} params.session User session
 * @param {object} params.safety SafetyCore evaluation result
 * @param {object|null} params.climateData Real-time & 24h forecast data
 * @param {object|null} params.forecast5dData 5-day regional forecast
 * @param {Array} params.clinicsData OSM facility results
 * @param {string|null} params.clinicsStatus Status of facility lookup
 * @returns {string} Fully composed WhatsApp message
 */
const LOW_CONFIDENCE_SYMPTOM_THRESHOLD = 0.50;
const NARROW_SYMPTOM_INTENTS = new Set([
  'symptom_fever', 'symptom_pregnancy', 'symptom_infant_child', 'symptom_general_adult',
]);

/**
 * Intents that carry no complaint-specific content of their own, so a literal
 * match on the symptom the user named is more trustworthy than the classifier's
 * guess. Intents with a concrete job (weather, facility lookup) are excluded —
 * someone asking for the nearest hospital must get the directory, not advice.
 */
const TOPIC_OVERRIDABLE_INTENTS = new Set([
  ...NARROW_SYMPTOM_INTENTS,
  'symptom_general_open',
  'greeting_smalltalk',
  'out_of_scope',
  'unknown',
]);

/**
 * Intents that must never be hijacked by symptom advice, at any confidence:
 * someone asking for the nearest labour room or pharmacy needs the directory,
 * even though their message also names a symptom.
 */
const TOPIC_PROTECTED_INTENTS = new Set([
  'facility_hospital_labour', 'facility_pharmacy',
]);

export function composeDeterministicResponse({
  routed,
  userMessage,
  userName = 'there',
  session = null,
  safety = null,
  climateData = null,
  forecast5dData = null,
  clinicsData = [],
  clinicsStatus = null,
}) {
  const profile = session?.profile || {};
  const rawLocale = profile.locale || routed.language || routed.lang || 'en';
  const locale = normalizeLocale(rawLocale);
  let intent = routed.intent;
  // SafetyCore is the authority on risk, as the header states. The router's
  // `urgency` is a probabilistic guess that fires `emergency_signal` on benign
  // messages ("my baby has cold and cough"). Honouring it here short-circuited
  // into composeSafeResponse with empty model text, which — at low risk — emits
  // nothing but the disclaimer line, so the user received no guidance at all.
  // Only SafetyCore may suppress the composed answer; when the router alone
  // cries emergency we fall through and still return real guidance, which
  // carries its own red-flag and 112 instructions.
  const isEmergency = safety?.riskLevel === 'emergency';

  if (NARROW_SYMPTOM_INTENTS.has(intent) && (routed.confidence || 0) < LOW_CONFIDENCE_SYMPTOM_THRESHOLD) {
    intent = 'symptom_general_open';
  }

  // 1. Critical Emergency Short-Circuit (Zero delay, deterministic safeguard)
  // If the user is asking where to find a hospital/clinic/pharmacy, never suppress the facility directory
  if (isEmergency && safety && intent !== 'facility_hospital_labour' && intent !== 'facility_pharmacy') {
    return composeSafeResponse({ safety, modelText: '' });
  }

  // 2. High Clinical Risk (Same day medical review)
  // If the user is specifically asking for healthcare facilities, deliver the directory results
  if (safety?.riskLevel === 'high' && intent !== 'facility_hospital_labour' && intent !== 'facility_pharmacy') {
    return composeSafeResponse({ safety, modelText: '' });
  }

  // 3. Named-Complaint Match (deterministic, script-independent)
  // The router is probabilistic and its confidence on everyday phrasings sits
  // far below the narrow-intent threshold ("I am having a cold, what should I
  // do?" scores ~0.14), so every unmatched complaint previously collapsed into
  // one catch-all template and unrelated questions received identical replies.
  // Matching the complaint the user literally named is far more reliable, and
  // it runs only AFTER the emergency/high-risk short-circuits above, so
  // SafetyCore remains authoritative.
  // Low-confidence predictions also land on unrelated intents — "my feet are
  // swelling a lot" is classified weather_now_24h at 0.14, which answered a
  // possible pre-eclampsia sign with a request for the user's location pin.
  // Genuine weather questions score ~0.91, so confidence separates the two
  // cleanly; explicit facility lookups are protected at any confidence.
  const routerIsUnsure = (routed.confidence || 0) < LOW_CONFIDENCE_SYMPTOM_THRESHOLD;
  const mayMatchTopic =
    !TOPIC_PROTECTED_INTENTS.has(intent) &&
    (TOPIC_OVERRIDABLE_INTENTS.has(intent) || routerIsUnsure);

  if (mayMatchTopic) {
    const topic = matchSymptomTopic(userMessage);
    if (topic) {
      const topicKey = resolveTopicKey(topic, profile);
      const topicText = t(topicKey, locale, { userName });
      // t() returns the key itself when a string is missing; never ship that.
      if (topicText && topicText !== topicKey) return topicText;
    }
  }

  // 4. Out of Scope -> Clarification Guidance
  if (intent === 'out_of_scope') {
    return t('out_of_scope_help', locale, { userName });
  }

  // 5. Intent Handlers
  switch (intent) {
    case 'symptom_general_adult': {
      return t('adult_symptom_guidance', locale);
    }
    case 'symptom_general_open': {
      return t('general_symptom_open', locale, { userName });
    }
    case 'weather_now_24h': {
      if (climateData?.forecast) {
        return compose24HourWeatherChangeAdvice(climateData.forecast, profile, userMessage);
      }
      if (climateData) {
        return t('weather_update', locale, {
          cityName: climateData.cityName || 'Your Location',
          temp: climateData.temperature,
          feelsLike: climateData.feelsLike,
          humidity: climateData.humidity,
          aqi: climateData.aqi,
          aqiCategory: climateData.aqiCategory || 'Moderate',
        });
      }
      return t('weather_no_loc', locale);
    }

    case 'weather_5day': {
      if (forecast5dData && forecast5dData.days?.length > 0) {
        return composeSimpleWeatherAdvice(forecast5dData, profile, userMessage);
      }
      return t('weather_5day_no_loc', locale);
    }

    case 'facility_hospital_labour': {
      if (clinicsData && clinicsData.length > 0) {
        let text = t('facility_hospital_header', locale);
        clinicsData.slice(0, 3).forEach((c, i) => {
          const dist = c.distanceText ? ` (${c.distanceText} away)` : '';
          text += `${i + 1}. *${c.name}*${dist}\n`;
          if (c.address) text += `   📍 ${c.address}\n`;
          text += `   🗺️ Map: ${c.mapsUrl}\n\n`;
        });
        text += t('facility_hospital_footer', locale);
        return text;
      }
      return t('facility_hospital_no_loc', locale);
    }

    case 'facility_pharmacy': {
      if (clinicsData && clinicsData.length > 0) {
        let text = t('facility_pharmacy_header', locale);
        clinicsData.slice(0, 3).forEach((c, i) => {
          const dist = c.distanceText ? ` (${c.distanceText} away)` : '';
          text += `${i + 1}. *${c.name}*${dist}\n`;
          if (c.address) text += `   📍 ${c.address}\n`;
          text += `   🗺️ Map: ${c.mapsUrl}\n\n`;
        });
        return text;
      }
      return t('facility_pharmacy_no_loc', locale);
    }

    case 'heat_hydration': {
      const isInfant = profile.subjectType === 'infant' || (profile.childAgeMonths != null && profile.childAgeMonths < 12);
      if (isInfant) {
        return t('heat_hydration_infant', locale);
      }
      return t('heat_hydration_maternal', locale);
    }

    case 'air_quality': {
      return t('air_quality_guidance', locale);
    }

    case 'symptom_fever': {
      return t('fever_guidance', locale);
    }

    case 'symptom_pregnancy': {
      return t('pregnancy_guidance', locale);
    }

    case 'symptom_infant_child': {
      return t('infant_guidance', locale);
    }

    case 'greeting_smalltalk': {
      return t('greeting', locale, { userName });
    }

    case 'daily_brief_subscribe': {
      return t('daily_brief_subscribe', locale);
    }

    case 'appointment_query': {
      const appts = (profile.appointments || []).filter(
        (a) => a.date >= new Date().toISOString().slice(0, 10),
      );
      if (!appts.length) {
        return t('appt_none', locale);
      }
      const next = appts[0];
      const today = new Date().toISOString().slice(0, 10);
      const isToday = next.date === today;

      let msg = isToday
        ? t('appt_today', locale, { label: next.label })
        : t('appt_next', locale, { label: next.label, date: next.date });

      if (climateData?.forecast) {
        const { i18nKey } = composeAppointmentWeatherAdvice(climateData.forecast, next, locale);
        msg += '\n\n' + t(i18nKey, locale);
      }
      return msg;
    }

    default: {
      return (
        `Thank you, ${userName}. 🌸\n\n` +
        (climateData ? `Current conditions in ${climateData.cityName || 'your area'}: ${climateData.temperature}°C, AQI ${climateData.aqi}.\n\n` : '') +
        `Please let me know if you need weather forecasts, hydration advice, or nearest hospital routing.`
      );
    }
  }
}
