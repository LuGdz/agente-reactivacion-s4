# Agente de Reactivación de Cuentas — Hackathon S4

Agente autónomo construido en el **Curso Claude para Productividad (S4)** con Cowork + OpenRouter + Supabase.

## ¿Qué hace?

Lee una tabla de cuentas en Supabase, identifica cuáles llevan más de 30 días sin contacto, redacta mensajes de reactivación personalizados, los verifica automáticamente antes de guardarlos, y registra cada corrida con su disparador (`manual` o `schedule`).

## Carril completado: Carril 2 — Verificación

El agente implementa un **loop de verificación híbrido** antes de escribir en la base de datos:

1. **Loop 1 · Worker** — Claude Sonnet redacta el mensaje de reactivación
2. **Loop 2a · Grader determinista** — código ($0): rechaza si supera 90 palabras o contiene frases prohibidas
3. **Loop 2b · Grader LLM** — Claude Haiku verifica tono, personalización y siguiente paso concreto
4. Si Haiku rechaza, Sonnet reintenta con el feedback (máx 3 intentos)
5. **Loop 3 · Escritura** — solo se guarda en Supabase si pasó la verificación

## Model Routing para reducir costos

| Modelo | Rol | Costo aprox. |
|---|---|---|
| `claude-sonnet-4.5` | Redacción (worker) | $3.00 / $15.00 por M tokens |
| `claude-3-haiku` | Verificación (grader) | $0.25 / $1.25 por M tokens |

Haiku cuesta ~12× menos que Sonnet. Usarlo solo para verificar (no para crear) reduce el costo total ~40-50% sin perder calidad en los mensajes finales.

**Costo real por corrida (4 cuentas):** ~$0.012 USD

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
