# Reflow — AI-Agent Returns Intelligence Platform
### Implementation plan & technical specification

**Tagline:** Turn returns into revenue, not just refunds.

---

## 1. Naming

**Chosen name: Reflow**

- Evokes redirecting product flow intelligently, instead of returns being a dead end
- Short, easy to say, works as a verb ("we reflow this SKU into resale")
- `.ai` / `.io` domain patterns are very likely available; a formal trademark and domain search is a Week 1 task before any public launch

**Backup names** (in case Reflow is unavailable at trademark/domain check):
1. **Recoup** — leans into the "recover margin" value prop
2. **Loopstream** — leans into the continuous data-feedback-loop angle
3. **Boomerang IQ** — friendlier, more consumer-facing tone

---

## 2. The problem (why this is worth building)

- Average e-commerce return rate is now running **~19–20.8% of online orders** (2026 benchmarks), roughly 2–3x the in-store rate.
- U.S. retail returns are projected near **$849.9B–$890B annually**, with online's share of that growing every year.
- Processing a single return costs **$10–$65** depending on category and logistics complexity.
- Only **~48% of returned items get resold at full price** — the rest are discounted, liquidated, donated, or destroyed, which is a hidden second cost on top of processing.
- Return fraud and abuse account for roughly **$100B+ per year**, with the NRF estimating retailers lose about **$13.70 per $100** of returns accepted to fraud.
- **45% of returns** are driven by sizing/fit/color mismatch — a largely preventable, pre-purchase problem, not a post-purchase one.
- **71% of shoppers** say a bad return experience would stop them shopping with a retailer again — so this is a retention problem, not just a cost problem.

**Core insight the product is built on:** almost every existing returns tool (Loop, Narvar, Happy Returns, ReturnGO) manages the *paperwork* of a return after the customer has already decided to send something back. The bigger opportunity is upstream (stop the preventable return before checkout) and downstream (recover more value from the return once it happens) — and both require a live, unified view of order, product, and customer data feeding autonomous decisions, not just a policy portal.

---

## 3. Product overview

Reflow is a SaaS layer that sits between a merchant's storefront/OMS and its reverse-logistics network. A coordinated set of AI agents:

1. **Predict** which orders are likely to be returned, before the sale completes
2. **Triage** returns the moment they're initiated, routing each item to its highest-value destination
3. **Recover** value automatically (resale, refurbishment, liquidation, or a "keep it" refund) instead of defaulting every return down the same expensive pipe
4. **Feed insights back** to merchandising so the root causes (bad size chart, inaccurate PDP, defect) actually get fixed

```mermaid
flowchart TD
    A[Storefront & OMS] --> D[Unified data layer]
    B[Carriers & 3PL] --> D
    C[Support & reviews] --> D
    D --> E[Risk agent]
    D --> F[Fraud agent]
    D --> G[Triage agent]
    D --> H[Chat agent]
    E --> I[Fewer returns]
    F --> I
    G --> J[Higher recovery]
    H --> K[Faster refunds]
    G -.feedback.-> D
```

---

## 4. AI agent specifications

| Agent | Trigger | Key inputs | Model type | Output / action | Guardrails |
|---|---|---|---|---|---|
| **Risk agent** | Item added to cart / checkout | Product return-rate history, customer return history, size/fit signals, reviews mentioning sizing | Lightweight classifier (gradient boosted trees) + rules | Return-propensity score; triggers a size-guide nudge or "runs small" flag | Never blocks a purchase; advisory only |
| **Fraud agent** | Return request initiated | Device/IP fingerprint, address history, account age, cross-order return velocity | Anomaly detection model + graph analysis across accounts/devices | Risk score routed to Triage agent; flags for manual review above threshold | Never auto-denies a return outright below a hard risk threshold — routes to human review |
| **Triage agent** | Return item received / photo-video uploaded | Item condition (vision model on photos/video), category, resale value model | Vision classifier + value-prediction model | Routes item to resale / refurb / liquidate / donate / destroy | Human-in-the-loop for high-value or ambiguous condition items |
| **Chat agent** | Customer opens return/exchange flow | Order data, product data, return policy, fraud/risk scores | LLM with tool access to order system + policy engine | Handles exchange, store credit upsell, or "keep it" refund offer for low-value items | Cannot override fraud-agent holds; escalates ambiguous cases to a human agent |
| **Insights agent** (background, not customer-facing) | Scheduled batch job | Return reasons, support transcripts, reviews, PDP content | LLM summarization + topic clustering | Weekly report to merchandising: top return drivers per SKU | Read-only; never edits product content automatically in v1 |

---

## 5. Data engineering architecture

### 5.1 Ingestion layer
- **Commerce platforms:** Shopify, BigCommerce, Magento/Adobe Commerce, Amazon Seller Central, WooCommerce
- **Logistics:** UPS, FedEx, USPS, DHL APIs; 3PL/WMS systems (ShipBob, ShipNetwork, etc.)
- **Support:** Zendesk, Gorgias, Intercom
- **Payments:** Stripe, Shopify Payments (for refund/chargeback correlation)

Connectors normalize each source into a common event schema and land raw events in a streaming layer (Kafka or a managed equivalent like AWS Kinesis/Confluent Cloud) before any transformation — this keeps the raw source of truth intact for reprocessing as models improve.

### 5.2 Storage & modeling
- **Warehouse:** Snowflake, BigQuery, or Databricks (pick based on merchant's existing stack — meet them where they are rather than forcing a migration)
- **Core unified model:** a Customer × Order × Product × Return event graph, so any agent can answer "what's this customer's return history," "what's this SKU's return rate by size," or "what did support say about this order" without a bespoke query each time

Simplified core schema:

```
customers(customer_id, email_hash, created_at, ltv, return_count, fraud_score)
orders(order_id, customer_id, order_date, items[], channel, total_value)
order_items(order_item_id, order_id, sku, size, color, price, return_risk_score)
returns(return_id, order_item_id, initiated_at, reason_code, condition_grade,
        routing_decision, recovered_value, fraud_flag)
products(sku, category, size_chart_id, return_rate_30d, review_sentiment)
support_events(event_id, order_id, channel, transcript_summary, sentiment)
```

### 5.3 Feature store & ML layer
- Feature store (Feast or a warehouse-native equivalent) serves the Risk, Fraud, and Triage agents with low-latency features (rolling return rate per SKU, customer return velocity, etc.)
- Vision pipeline (fine-tuned image/video classifier) grades returned-item condition from customer-submitted photos/video
- All agent decisions and outcomes are logged back to the warehouse to continuously retrain models and to support human review/audit

### 5.4 MLOps / feedback loop
- Every agent action is logged with the features it saw and the outcome, so model drift is measurable per-agent
- Human review queue for Fraud and Triage edge cases doubles as labeled training data
- Weekly retraining cadence for Risk and Fraud models; Triage vision model retrained as condition-grading volume grows

---

## 6. Recommended tech stack

| Layer | Primary recommendation | Notes |
|---|---|---|
| Event streaming | Kafka / Confluent Cloud | Kinesis if already AWS-native |
| Warehouse | Snowflake or BigQuery | Match the merchant's existing analytics stack |
| Feature store | Feast | Or warehouse-native features for early MVP to avoid extra infra |
| ML models | Gradient-boosted trees (XGBoost/LightGBM) for Risk/Fraud; fine-tuned vision model for Triage | Start with off-the-shelf models before custom training |
| Agent orchestration | LLM with tool-calling (Chat, Insights agents) | Keep Risk/Fraud/Triage as classical ML, not LLM-driven, for speed, cost, and auditability |
| Backend | Python (FastAPI) microservices per agent | Independent deploy/scale per agent |
| Frontend (merchant dashboard) | React | Returns queue, agent decision review, analytics |
| Storefront integration | Shopify App (Polaris UI) for MVP | Widest reach, fastest install |

---

## 7. MVP scope & phased roadmap

| Phase | Timeline | Scope |
|---|---|---|
| **Phase 0 — Design partner discovery** | Month 0–1 | 3–5 mid-market DTC apparel/footwear merchants (highest return rates); validate data access and willingness to pay |
| **Phase 1 — MVP** | Month 1–4 | Shopify integration, unified data layer, **Fraud agent** + **Chat agent** only (fastest ROI, lowest model risk) |
| **Phase 2 — Predictive layer** | Month 4–7 | **Risk agent** live at checkout; size-guide nudges; A/B test against control group to prove return-rate reduction |
| **Phase 3 — Recovery engine** | Month 7–10 | **Triage agent** with vision-based condition grading; resale/liquidation routing integrations |
| **Phase 4 — Insights & scale** | Month 10–12+ | **Insights agent**; BigCommerce/Magento connectors; enterprise fraud-rule customization |

Starting with Fraud + Chat (not Risk first) is deliberate: they're the fastest to show dollar-denominated ROI to a design partner without needing months of pre-purchase A/B data to prove impact.

---

## 8. Business model

- **Base subscription:** tiered by monthly order volume (e.g., Starter / Growth / Enterprise), covers dashboard, Chat agent, and Fraud agent
- **Success fee:** a percentage of *recovered value* above a measured pre-Reflow baseline — this aligns pricing with the merchant's actual ROI rather than being a flat cost center they have to justify separately
- **Enterprise add-ons:** custom fraud rules, dedicated onboarding, SSO/security review, volume-based SLAs

---

## 9. Go-to-market

1. **Beachhead:** mid-market DTC apparel/footwear brands ($5M–$100M revenue) — highest return rates (30–40%), most acutely feel the margin pain, fastest sales cycles
2. **Channel:** Shopify App Store listing + returns/logistics agency partnerships for warm intros
3. **Proof asset:** a "Reflow Returns Audit" — free diagnostic that ingests a merchant's last 90 days of return data and estimates recoverable margin, used as the top-of-funnel lead magnet
4. **Expansion:** electronics and multi-category retailers once the fraud + triage models have enough cross-category training data

---

## 10. Competitive differentiation

| | Loop / Narvar / Happy Returns | Reflow |
|---|---|---|
| Return label/portal | Yes | Yes |
| Policy management | Yes | Yes |
| Pre-purchase return prediction | No | **Yes** |
| Autonomous fraud detection | Limited/rules-based | **ML-driven, cross-account** |
| Condition-based resale/liquidation routing | Manual/limited | **Automated (vision-based)** |
| Merchandising feedback loop | No | **Yes** |

---

## 11. Success metrics (what a pilot merchant should track)

- Return rate: before vs. after (target: measurable decline within one quarter of Risk agent live)
- $ recovered per returned item (target: move the 48%-full-price-resale baseline upward)
- Fraud $ caught / false-positive rate
- Time-to-refund (customer experience metric)
- Returns-related CSAT / repeat purchase rate

---

## 12. Team needed to build the MVP

- 1 founding engineer (data platform / streaming + warehouse)
- 1 ML engineer (Risk + Fraud models)
- 1 full-stack engineer (Shopify app + merchant dashboard)
- 1 founder/PM owning design-partner relationships and GTM
- Fractional: reverse-logistics/resale-channel advisor (helps wire up liquidation/resale partners for the Triage agent)

---

## 13. Key risks & mitigations

| Risk | Mitigation |
|---|---|
| Merchants reluctant to share sensitive order/customer data | Start with read-only, aggregated data access; offer on-prem/VPC deployment for enterprise |
| Fraud agent false positives alienate good customers | Human-in-the-loop review above a conservative risk threshold, not auto-denial |
| Vision-based condition grading is inaccurate early on | Human review queue doubles as labeled training data; don't fully automate high-value routing until accuracy is proven |
| Long sales cycles with enterprise retailers | Beachhead in mid-market DTC first, where sales cycles are shorter and pain is most acute |

---

## 14. Sources referenced for market sizing

- National Retail Federation, *2025 Retail Returns Landscape* (benchmark heading into 2026)
- Appriss Retail & Deloitte, *Consumer Returns in the Retail Industry*
- Compiled 2025–2026 industry benchmarks (Narvar, Baymard Institute, McKinsey, PwC, Forrester, DHL, KPMG, Statista, ShipNetwork, Richpanel, Eightx, Redo)

*(Figures cited are industry benchmarks as of mid-2026 and should be re-validated against the latest NRF/Deloitte releases before using in investor materials.)*
