# Agente de Reactivación de Cuentas — Hackathon S4

Agente autónomo construido en el **Curso Claude para Productividad (S4)** con Cowork + OpenRouter + Supabase.

## ¿Qué hace?

Lee una tabla de cuentas en Supabase, identifica cuáles llevan más de 30 días sin contacto, redacta mensajes de reactivación personalizados, los verifica automáticamente antes de guardarlos, y registra cada corrida con su disparador (`manual` o `schedule`).

## Carriles completados ✅

### Carril 1 — Fundamentos
El agente se conecta a Supabase, lee la tabla `cuentas`, aplica la regla de los 30 días y decide solo a quién reactivar. Guarda los mensajes y cambia el estatus a `contactado`.

### Carril 2 — Verificación
Loop de auto-verificación híbrido antes de escribir en la base de datos:

1. **Loop 1 · Worker** — Claude Sonnet redacta el mensaje personalizado
2. **Loop 2a · Grader determinista** — código puro ($0.00): rechaza si supera 90 palabras o contiene frases prohibidas
3. **Loop 2b · Grader LLM** — Claude Haiku verifica tono, personalización y siguiente paso concreto
4. Si Haiku rechaza, Sonnet reintenta con el feedback (máx 3 intentos)
5. **Loop 3 · Escritura** — solo se guarda si pasó la verificación

### Carril 3 — Autónomo
El agente registra cada corrida en la tabla `corridas` con el campo `disparador` (`manual` o `schedule`). Tarea programada con `/schedule` de Cowork para ejecutarse automáticamente cada día a las 9am.

## 🏆 Bonus Experto: Model Routing con OpenRouter

Implementación real de model routing para reducir costos ~50% sin perder calidad:

| Modelo | Rol | Precio entrada | Precio salida |
|---|---|---|---|
| `claude-sonnet-4.5` | Worker (redacta) | $3.00 / M tokens | $15.00 / M tokens |
| `claude-3-haiku` | Grader (verifica) | $0.25 / M tokens | $1.25 / M tokens |

**Por qué funciona:** Haiku cuesta 12× menos que Sonnet. Para juzgar si un mensaje tiene buen tono (sí/no), no necesitas el modelo más potente — solo para crearlo. El grader determinista (código puro) filtra los casos obvios antes de gastar tokens en cualquier LLM.

**Costo real medido:** ~$0.012 USD por corrida de 4 cuentas (vs ~$0.024 si todo fuera Sonnet).

## Variables de entorno requeridas

```bash
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_KEY=tu_service_role_key
OPENROUTER_API_KEY=tu_openrouter_key
DISPARADOR=manual   # o 'schedule' si lo dispara un cron
```

## Cómo correrlo

```bash
node agente.js
```

## Estructura de tablas en Supabase

**`cuentas`** — empresa, contacto, ultimo_contacto, estatus_agente, mensaje_generado, verificado, intentos, costo_usd

**`corridas`** — ejecutada_en, carril, cuentas_procesadas, cuentas_contactadas, costo_total_usd, disparador

## Resultado en Supabase

- Cuentas con +30 días → `estatus_agente = 'contactado'` + mensaje verificado guardado
- Cuentas recientes → sin cambios
- Tabla `corridas` → registro de cada ejecución con `disparador = 'schedule'` o `'manual'`
