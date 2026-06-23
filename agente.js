#!/usr/bin/env node
/**
 * CARRIL 2 · VERIFICACIÓN  (Loop 1 + Loop 2 + Loop 3)
 * =============================================================================
 * ⚠️ VERSIÓN AVANZADA / EN CÓDIGO (= el BONUS de OpenRouter).
 * La ruta recomendada del reto es SIN código: usa PROMPTS_COWORK.md, donde
 * Cowork se verifica a sí mismo y NO necesitas OpenRouter.
 * Este archivo muestra el patrón PRO de routing de costos: un modelo barato
 * (Haiku) verifica el trabajo del modelo potente. Requiere OPENROUTER_API_KEY.
 * =============================================================================
 * -----------------------------------------------------------------------------
 * Meta: como el Carril 1, PERO el agente VERIFICA su propio mensaje antes de
 *       guardarlo. Si el verificador lo rechaza, el worker reintenta con feedback.
 *
 * Loop 2 = grader híbrido:
 *   - determinista (código, $0): longitud + frases prohibidas
 *   - LLM barato (Haiku): juzga tono + personalización + siguiente paso
 *
 * Hay 3 huecos // TODO . El esqueleto de lectura/escritura ya viene resuelto.
 * -----------------------------------------------------------------------------
 */
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const OR_KEY = process.env.OPENROUTER_API_KEY;
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;

const WORKER_MODEL = "anthropic/claude-sonnet-4.5";
const GRADER_MODEL = "anthropic/claude-3-haiku";
const DIAS_UMBRAL = 30, MAX_INTENTOS = 3, MAX_PALABRAS = 90;
const FRASES_PROHIBIDAS = ["estimado cliente", "a quien corresponda", "quedamos a sus órdenes"];
const PRECIOS = {
  "anthropic/claude-sonnet-4.5": { in: 3.0, out: 15.0 },
  "anthropic/claude-3-haiku":    { in: 0.25, out: 1.25 },
};
const sbHeaders = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" });
const diasDesde = (f) => Math.floor((Date.now() - new Date(f).getTime()) / 86400000);
const palabras = (t) => t.trim().split(/\s+/).filter(Boolean).length;
const costo = (m, u) => { const p = PRECIOS[m]; return !p || !u ? 0 : (u.prompt_tokens/1e6)*p.in + (u.completion_tokens/1e6)*p.out; };

async function llamar(model, system, user, max = 300) {
  const r = await fetch(OR_URL, { method: "POST",
    headers: { Authorization: `Bearer ${OR_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_tokens: max, temperature: 0.7, messages: [{ role:"system", content:system }, { role:"user", content:user }] }) });
  if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${await r.text()}`);
  const d = await r.json();
  return { text: d.choices[0].message.content.trim(), usage: d.usage || {prompt_tokens:0,completion_tokens:0,total_tokens:0} };
}

// Loop 1
async function redactar(cuenta, feedback) {
  const system = "Ejecutivo de cuenta. Mensaje de reactivación breve (máx 90 palabras), cálido, personalizado, con siguiente paso concreto. Solo el cuerpo.";
  let user = `Empresa: ${cuenta.empresa}\nContacto: ${cuenta.contacto}\nEtapa: ${cuenta.etapa}\n\nRedacta el mensaje.`;
  if (feedback) user += `\n\nTu intento previo fue RECHAZADO. Corrige esto:\n${feedback}`;
  const { text, usage } = await llamar(WORKER_MODEL, system, user);
  return { text, costo: costo(WORKER_MODEL, usage) };
}

// Loop 2a — determinista
function graderCodigo(texto) {
  const n = palabras(texto);
  if (n > MAX_PALABRAS)
    return { pasa: false, feedback: `Demasiado largo: ${n} palabras (máx ${MAX_PALABRAS}). Sé más conciso.` };
  const prohibida = FRASES_PROHIBIDAS.find(f => texto.toLowerCase().includes(f));
  if (prohibida)
    return { pasa: false, feedback: `Frase prohibida detectada: "${prohibida}". Usa un tono más natural.` };
  return { pasa: true };
}

// Loop 2b — LLM barato
async function graderLLM(texto, cuenta) {
  const system = 'Evaluas mensajes de reactivación. Aprueba solo si tono cálido + personalizado + siguiente paso. Responde SOLO JSON: {"aprueba":true/false,"razon":"..."}';
  const user = `Empresa: ${cuenta.empresa}, Contacto: ${cuenta.contacto}.\nMensaje:\n"${texto}"`;
  const { text, usage } = await llamar(GRADER_MODEL, system, user, 180);
  let v; try { v = JSON.parse(text.match(/\{[\s\S]*\}/)[0]); } catch { v = { aprueba:/true/i.test(text), razon:text }; }
  return { pasa: !!v.aprueba, feedback: v.razon, costo: costo(GRADER_MODEL, usage) };
}

// Loop 1+2
async function procesar(cuenta) {
  let feedback = null, intentos = 0, costoTotal = 0, texto = "", ok = false;
  for (let i = 1; i <= MAX_INTENTOS; i++) {
    intentos = i;
    const w = await redactar(cuenta, feedback); costoTotal += w.costo; texto = w.text;

    const det = graderCodigo(texto);
    if (!det.pasa) { feedback = det.feedback; continue; } // gratis: no llama al LLM

    const llm = await graderLLM(texto, cuenta); costoTotal += llm.costo;
    if (llm.pasa) { ok = true; break; }
    feedback = llm.feedback;
  }
  return { texto, intentos, costo: costoTotal, ok };
}

async function leer() {
  const r = await fetch(`${SB_URL}/rest/v1/cuentas?estatus_agente=eq.pendiente&select=*&order=ultimo_contacto.asc`, { headers: sbHeaders() });
  if (!r.ok) throw new Error(`SELECT ${r.status}`); return r.json();
}
async function guardar(id, patch) {
  const r = await fetch(`${SB_URL}/rest/v1/cuentas?id=eq.${id}`, { method:"PATCH", headers: sbHeaders(), body: JSON.stringify(patch) });
  if (!r.ok) throw new Error(`PATCH ${r.status}`);
}

async function registrarCorrida({ procesadas, contactadas, costoTotal }) {
  const disparador = process.env.DISPARADOR || "manual";
  const payload = {
    ejecutada_en:       new Date().toISOString(),
    carril:             "carril2_verificacion",
    cuentas_procesadas: procesadas,
    cuentas_contactadas: contactadas,
    costo_total_usd:    parseFloat(costoTotal.toFixed(6)),
    disparador,          // 'manual' | 'schedule' | 'webhook'
  };
  const r = await fetch(`${SB_URL}/rest/v1/corridas`, {
    method: "POST", headers: sbHeaders(), body: JSON.stringify(payload)
  });
  if (!r.ok) console.warn("⚠️  No se pudo registrar corrida:", r.status);
  else console.log(`\n📋 Corrida registrada en Supabase (disparador='${disparador}')`);
}

async function main() {
  const cuentas = await leer();
  let procesadas = 0, contactadas = 0, costoTotal = 0;

  for (const c of cuentas) {
    const dias = c.ultimo_contacto ? diasDesde(c.ultimo_contacto) : 9999;
    if (dias < DIAS_UMBRAL) continue;
    procesadas++;
    console.log(`\n▸ ${c.empresa} (${c.contacto}) — ${dias} días`);
    const r = await procesar(c);
    costoTotal += r.costo;
    await guardar(c.id, {
      mensaje_generado: r.texto,
      verificado:       r.ok,
      intentos:         r.intentos,
      costo_usd:        parseFloat(r.costo.toFixed(6)),
      estatus_agente:   r.ok ? "contactado" : "omitido",
    });
    if (r.ok) contactadas++;
    console.log(`  ${r.ok ? "✓ verificado" : "✗ no pasó"}  (${r.intentos} intento(s), $${r.costo.toFixed(5)})`);
  }

  await registrarCorrida({ procesadas, contactadas, costoTotal });
  console.log("\nListo. Revisa 'cuentas' y 'corridas' en Supabase.");
}
main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
