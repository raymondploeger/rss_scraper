const GENERIC_SOURCE_TOPICS = new Set([
  "general",
  "other",
  "producers",
  "vendor",
  "vendors",
  "news",
  "industry",
]);

const CLASSIFICATION_RULES = [
  {
    id: "banknotes",
    topic: "Banknotes",
    tags: ["banknotes"],
    domains: ["banknotes"],
    // Feed keywords are normally metadata, not article evidence. This exact
    // semantic label is an intentional exception: it may establish only the
    // banknotes domain for keyword-only feed entries.
    keywordDomainTerms: ["banknote", "banknotes"],
    profileSignals: ["central_bank"],
    minScore: 1,
    sourceTerms: ["banknotenews", "notafilia"],
    terms: [
      "banknote",
      "banknotes",
      "bank note",
      "bank notes",
      "currency note",
      "currency notes",
      "central bank",
      "cash cycle",
      "cash management",
      "counterfeit currency",
      "counterfeit deterrence",
      "new note",
      "polymer note",
      "commemorative note",
      "redenomination",
      "banknoten",
      "zentralbank",
      "billet de banque",
      "billets de banque",
      "banque centrale",
      "billete de banco",
      "billetes de banco",
      "billete bancario",
      "billetes bancarios",
      "banco central",
      "bankbiljet",
      "bankbiljetten",
    ],
  },
  {
    id: "border_control",
    topic: "Identity Documents",
    tags: ["border control", "travel documents"],
    domains: ["identity_documents"],
    profileSignals: ["border_control"],
    // A broad title match is useful for short press-release headlines, but feed
    // snippets often include site navigation and tag clouds. Keep the generic
    // terms title-only and allow snippet matches only for unambiguous phrases.
    profileSignalTitleTerms: [
      "border",
      "ees",
      "etias",
      "border management",
      "integrated border management",
      "automated clearance",
      "entry exit",
      "entry/exit",
      "entry-exit",
      "border police",
      "grenzpolizei",
      "grenzkontrolle",
      "grenzschutz",
      "document inspection",
      "police aux frontières",
      "controle frontalier",
      "control fronterizo",
      "policía fronteriza",
      "passport control",
      "e-gate",
      "egate",
      "automated border control",
      "automated clearance",
      "border management",
      "integrated border management",
      "immigration control",
    ],
    profileSignalContentTerms: [
      "border control",
      "border crossing",
      "border police",
      "passport control",
      "automated border control",
      "entry exit system",
      "electronic travel authorization",
      "electronic travel authorisation",
      "document inspection",
      "traveller processing",
      "airport preclearance",
      "immigration control",
    ],
    terms: [
      "border control",
      "border crossing",
      "border security",
      "frontier",
      "preclearance",
      "entry/exit",
      "entry-exit",
      "entry exit system",
      "ees",
      "etias",
      "border management",
      "integrated border management",
      "automated clearance",
      "border police",
      "grenzpolizei",
      "grenzkontrolle",
      "grenzschutz",
      "grenzübergang",
      "grenzuebergang",
      "einreise ausreise system",
      "einreise-ausreise-system",
      "reisedokumentenkontrolle",
      "document inspection",
      "traveller processing",
      "electronic travel authorisation",
      "electronic travel authorization",
      "travel authorisation",
      "travel authorization",
      "traveller",
      "traveler",
      "immigration",
      "asylum",
      "airport preclearance",
      "cross-border",
      "contrôle aux frontières",
      "contrôle frontalier",
      "police aux frontières",
      "système entrée/sortie",
      "système d’entrée/de sortie",
      "inspection de documents",
      "contrôle de documents",
      "control fronterizo",
      "policía fronteriza",
      "sistema de entradas y salidas",
      "inspección de documentos",
      "control de documentos",
    ],
  },
  {
    id: "identity_documents",
    topic: "Identity Documents",
    tags: ["identity documents", "secure documents"],
    domains: ["identity_documents"],
    profileSignals: ["passport_authority"],
    terms: [
      "identity document",
      "identity documents",
      "secure document",
      "secure documents",
      "document security",
      "security document",
      "id document",
      "id documents",
      "e-passport",
      "epassport",
      "ausweisdokument",
      "ausweisdokumente",
      "sicherheitsdokument",
      "sicherheitsdokumente",
      "document d’identité",
      "documents d’identité",
      "documento de identidad",
      "documentos de identidad",
      "documento seguro",
      "documentos seguros",
      "identiteitsdocument",
      "identiteitsdocumenten",
    ],
  },
  {
    id: "passports",
    topic: "Identity Documents",
    tags: ["passports"],
    domains: ["identity_documents"],
    profileSignals: ["passport_authority"],
    terms: [
      "passport",
      "passports",
      "travel document",
      "travel documents",
      "reisepass",
      "reisepässe",
      "passeport",
      "passeports",
      "titre de voyage",
      "titres de voyage",
      "pasaporte",
      "pasaportes",
      "documento de viaje",
      "documentos de viaje",
      "paspoort",
      "paspoorten",
    ],
  },
  {
    id: "id_cards",
    topic: "Identity Documents",
    tags: ["id cards"],
    domains: ["identity_documents"],
    profileSignals: ["passport_authority"],
    terms: [
      "id card",
      "id cards",
      "identity card",
      "identity cards",
      "national id",
      "driver license",
      "driver licenses",
      "driver's license",
      "driver’s license",
      "driving licence",
      "driving licences",
      "mobile driver license",
      "mobile driver's license",
      "mobile driving licence",
      "mdl",
      "personalausweis",
      "personalausweise",
      "carte d’identité",
      "cartes d’identité",
      "tarjeta de identidad",
      "tarjetas de identidad",
      "documento nacional de identidad",
      "identiteitskaart",
      "identiteitskaarten",
      "rijbewijs",
      "rijbewijzen",
    ],
  },
  {
    id: "visas",
    topic: "Identity Documents",
    tags: ["visas"],
    domains: ["identity_documents"],
    profileSignals: ["passport_authority"],
    terms: [
      "visa",
      "visas",
      "evisa",
      "e-visa",
      "residence permit",
      "residence permits",
      "visum",
      "visaerteilung",
      "permis de séjour",
      "permis de sejour",
      "visado",
      "visados",
      "permiso de residencia",
      "verblijfsvergunning",
      "verblijfsvergunningen",
    ],
  },
  {
    id: "biometrics",
    topic: "Digital Identity & Biometrics",
    tags: ["biometrics", "biometric verification"],
    domains: ["digital_identity_biometrics"],
    profileSignals: ["identity_verification"],
    terms: [
      "biometric",
      "biometrics",
      "facial recognition",
      "face recognition",
      "fingerprint",
      "fingerprints",
      "iris recognition",
      "iris scan",
      "liveness",
      "biometrie",
      "biométrie",
      "biometría",
      "gesichtserkennung",
      "reconnaissance faciale",
      "reconocimiento facial",
      "empreinte digitale",
      "empreintes digitales",
      "huella dactilar",
      "huellas dactilares",
    ],
  },
  {
    id: "digital_identity",
    topic: "Digital Identity & Biometrics",
    tags: ["digital identity"],
    domains: ["digital_identity_biometrics"],
    profileSignals: ["identity_verification"],
    terms: [
      "digital identity",
      "digital trust service",
      "mobile id",
      "eid",
      "digital id",
      "identity wallet",
      "digital wallet",
      "digital wallets",
      "verifiable credential",
      "verifiable credentials",
      "cryptographic identity",
      "identity ecosystem",
      "identity system",
      "age verification",
      "digitale identität",
      "identité numérique",
      "identité digitale",
      "identidad digital",
      "carteira digital",
      "cartera digital",
      "portefeuille numérique",
      "digitale portefeuille",
    ],
  },
  {
    id: "identity_verification",
    topic: "Digital Identity & Biometrics",
    tags: ["identity verification", "authentication"],
    domains: ["digital_identity_biometrics"],
    profileSignals: ["identity_verification"],
    terms: [
      "identity verification",
      "id verification",
      "document verification",
      "authentication",
      "identity proofing",
      "age verification",
      "kyc",
      "onboarding",
      "fraud detection",
      "identitätsprüfung",
      "identitätsverifizierung",
      "authentifizierung",
      "vérification d’identité",
      "verification d’identité",
      "authentification",
      "verificación de identidad",
      "verificacion de identidad",
      "autenticación",
      "autenticacion",
    ],
  },
  {
    id: "security_features",
    topic: "Shared Security Printing",
    tags: ["security features"],
    domains: ["security_printing"],
    profileSignals: ["security_printer"],
    terms: [
      "hologram",
      "holography",
      "optically variable",
      "security thread",
      "security ink",
      "intaglio",
      "micro-optics",
      "micro optics",
      "polycarbonate",
      "laminate",
      "substrate",
      "sicherheitsmerkmal",
      "sicherheitsmerkmale",
      "sicherheitsdruck",
      "hologramm",
      "élément de sécurité",
      "éléments de sécurité",
      "encre de sécurité",
      "encres de sécurité",
      "característica de seguridad",
      "características de seguridad",
      "tinta de seguridad",
      "tintas de seguridad",
      "holograma",
      "hologramas",
      "veiligheidskenmerk",
      "veiligheidskenmerken",
      "veiligheidsinkt",
    ],
    // OVD is also the Dutch emergency-services abbreviation for Officier van
    // Dienst. Treat it as security-printing evidence only when its local
    // article text also establishes an optical or document-security context.
    conditionalTerms: [
      // Generic product-security language is not evidence of security
      // printing. It needs nearby banknote, secure-document or optical
      // corroboration before it can classify an article.
      {
        term: "security feature",
        corroboratingTerms: [
          "banknote",
          "banknotes",
          "bank note",
          "bank notes",
          "document security",
          "security document",
          "secure document",
          "passport",
          "identity document",
          "optically variable",
          "hologram",
          "holography",
          "security ink",
          "security thread",
          "anti-counterfeit",
          "counterfeit",
        ],
      },
      {
        term: "security features",
        corroboratingTerms: [
          "banknote",
          "banknotes",
          "bank note",
          "bank notes",
          "document security",
          "security document",
          "secure document",
          "passport",
          "identity document",
          "optically variable",
          "hologram",
          "holography",
          "security ink",
          "security thread",
          "anti-counterfeit",
          "counterfeit",
        ],
      },
      {
        term: "ovd",
        corroboratingTerms: [
          "optically variable",
          "optical security",
          "hologram",
          "holography",
          "document security",
          "security document",
          "anti-counterfeit",
          "counterfeit",
        ],
      },
      {
        term: "dovid",
        corroboratingTerms: [
          "banknote",
          "banknotes",
          "bank note",
          "bank notes",
          "document security",
          "security document",
          "counterfeit",
          "anti-counterfeit",
        ],
      },
      {
        term: "security printing",
        corroboratingTerms: [
          "banknote",
          "banknotes",
          "bank note",
          "bank notes",
          "secure document",
          "secure documents",
          "passport booklet",
          "passport booklets",
          "pre-press",
          "prepress",
          "printing equipment",
          "finishing",
          "manufacture",
          "manufacturing",
          "production",
        ],
      },
      {
        term: "passport booklet",
        corroboratingTerms: [
          "factory",
          "manufacture",
          "manufacturing",
          "production",
          "personalisation",
          "personalization",
        ],
      },
      {
        term: "passport booklets",
        corroboratingTerms: [
          "factory",
          "manufacture",
          "manufacturing",
          "production",
          "personalisation",
          "personalization",
        ],
      },
      {
        term: "optical security",
        corroboratingTerms: [
          "banknote",
          "banknotes",
          "bank note",
          "bank notes",
          "document security",
          "security document",
          "counterfeit",
          "anti-counterfeit",
        ],
      },
    ],
  },
];

function normalize(value) {
  return String(value || "").toLowerCase();
}

function matchesTerm(text, term) {
  const normalizedTerm = normalize(term).trim();
  if (!normalizedTerm) {
    return false;
  }

  if (/^[a-z0-9\s-]+$/i.test(normalizedTerm)) {
    return new RegExp(`(^|[^a-z0-9])${normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(text);
  }

  return text.includes(normalizedTerm);
}

function matchedInputFields(term, fields, combinedText, combinedField) {
  const matches = fields
    .filter(({ text }) => matchesTerm(text, term))
    .map(({ name }) => name);
  return matches.length ? matches : (matchesTerm(combinedText, term) ? [combinedField] : []);
}

function evaluateRule(text, sourceText, rule, localArticleText = text, evidenceFields = null) {
  const contributions = evidenceFields ? [] : null;
  const rejectedConditions = evidenceFields ? [] : null;
  const contentScore = rule.terms.reduce((score, term) => {
    if (!matchesTerm(text, term)) return score;
    if (contributions) {
      contributions.push({
        kind: "local_text",
        term,
        inputFields: matchedInputFields(term, evidenceFields.local, text, "combined_local"),
        contribution: 1,
      });
    }
    return score + 1;
  }, 0) + (rule.conditionalTerms || []).reduce((score, { term, corroboratingTerms = [] }) => {
    if (!evidenceFields) {
      return matchesTerm(localArticleText, term) && corroboratingTerms.some((corroboratingTerm) => matchesTerm(localArticleText, corroboratingTerm))
        ? score + 1
        : score;
    }
    const triggerFields = matchedInputFields(term, evidenceFields?.local || [], localArticleText, "combined_local");
    const corroboratingEvidence = corroboratingTerms
      .map((corroboratingTerm) => ({
        term: corroboratingTerm,
        inputFields: matchedInputFields(corroboratingTerm, evidenceFields?.local || [], localArticleText, "combined_local"),
      }))
      .filter(({ inputFields }) => inputFields.length);
    if (matchesTerm(localArticleText, term) && corroboratingEvidence.length) {
      if (contributions) {
        contributions.push({
          kind: "conditional_local_text",
          term,
          inputFields: triggerFields,
          corroboratingEvidence,
          contribution: 1,
        });
      }
      return score + 1;
    }
    if (rejectedConditions && triggerFields.length) {
      rejectedConditions.push({
        term,
        inputFields: triggerFields,
        reason: "missing_local_corroboration",
      });
    }
    return score;
  }, 0);
  const sourceScore = (rule.sourceTerms || []).reduce((score, term) => {
    if (!matchesTerm(sourceText, term)) return score;
    if (contributions) {
      contributions.push({
        kind: "approved_source_exception",
        term,
        inputFields: matchedInputFields(term, evidenceFields.source, sourceText, "combined_source"),
        contribution: 1,
      });
    }
    return score + 1;
  }, 0);
  const score = contentScore + sourceScore;
  const minScore = sourceScore > 0 ? 1 : Number(rule.minScore || 1);
  return {
    score: score >= minScore ? score : 0,
    contributions,
    rejectedConditions,
  };
}

function scoreRule(text, sourceText, rule, localArticleText = text) {
  return evaluateRule(text, sourceText, rule, localArticleText).score;
}

function hasKeywordDomainMatch(keywords, rule) {
  const allowedTerms = rule.keywordDomainTerms || [];
  return allowedTerms.some((term) => keywords.some((keyword) => normalize(keyword).trim() === normalize(term).trim()));
}

function pickTopic(currentTopic, matchedRules, sourceText) {
  const normalizedTopic = normalize(currentTopic).trim();
  const matchedIds = new Set(matchedRules.map((rule) => rule.id));
  const banknoteSource = ["banknotenews", "notafilia"].some((term) => matchesTerm(sourceText, term));

  if (matchedIds.has("banknotes") && (banknoteSource || normalizedTopic === "banknotes")) {
    return "Banknotes";
  }

  // Rules are ordered by their matched evidence score. Prefer that strongest
  // classification for the card's single headline topic; the full multi-label
  // domain set remains available for profile matching and explanation.
  const strongestMatchedTopic = matchedRules.find((rule) => rule.topic)?.topic;
  if (strongestMatchedTopic) {
    return strongestMatchedTopic;
  }

  if (normalizedTopic && !GENERIC_SOURCE_TOPICS.has(normalizedTopic)) {
    return currentTopic;
  }

  return currentTopic || "General";
}

function classifyArticle(input = {}, includeProvenance = false) {
  const {
  title = "",
  contentSnippet = "",
  topic = "",
  source = "",
  feedName = "",
  link = "",
  keywords = [],
  } = input;
  const titleText = normalize(title);
  const contentSnippetText = normalize(contentSnippet);
  const localArticleText = normalize([title, contentSnippet].join(" "));
  // URLs often contain topical slugs unrelated to the article's actual subject.
  // They must not create classifications or profile signals without local text.
  const text = normalize([
    title,
    contentSnippet,
  ].join(" "));
  const sourceText = normalize([source, feedName].join(" "));
  const normalizedKeywords = Array.isArray(keywords) ? keywords : [];
  const evidenceFields = includeProvenance ? {
    local: [
      { name: "title", text: titleText },
      { name: "contentSnippet", text: contentSnippetText },
    ],
    source: [
      { name: "source", text: normalize(source) },
      { name: "feedName", text: normalize(feedName) },
    ],
  } : null;
  const ruleEntries = CLASSIFICATION_RULES
    .map((rule) => {
      const evaluation = includeProvenance
        ? evaluateRule(text, sourceText, rule, localArticleText, evidenceFields)
        : { score: scoreRule(text, sourceText, rule, localArticleText) };
      return { rule, ...evaluation };
    });
  const matchedEntries = ruleEntries
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score);
  const matchedRules = matchedEntries.map((entry) => entry.rule);

  const semanticTags = Array.from(new Set(matchedRules.flatMap((rule) => rule.tags)));
  const keywordDomainRules = CLASSIFICATION_RULES.filter((rule) => hasKeywordDomainMatch(normalizedKeywords, rule));
  const domains = Array.from(new Set([
    ...matchedRules.flatMap((rule) => rule.domains || []),
    ...keywordDomainRules.flatMap((rule) => rule.domains || []),
  ]));
  const profileSignalEvidence = includeProvenance ? [] : null;
  const profileSignals = Array.from(new Set(matchedRules.flatMap((rule) => {
    if (Array.isArray(rule.profileSignalTitleTerms) && rule.profileSignalTitleTerms.length) {
      const matchesTitle = rule.profileSignalTitleTerms.some((term) => matchesTerm(titleText, term));
      const matchesContent = (rule.profileSignalContentTerms || [])
        .some((term) => matchesTerm(text, term));
      const includedSignals = matchesTitle || matchesContent
        ? rule.profileSignals || []
        : (rule.profileSignals || []).filter((profileId) => profileId !== "border_control");
      if (includeProvenance) {
        (rule.profileSignals || []).forEach((profileId) => {
          profileSignalEvidence.push({
            ruleId: rule.id,
            profileId,
            included: includedSignals.includes(profileId),
            gate: profileId === "border_control" ? "restricted_border_control" : "rule_match",
            titleEvidence: rule.profileSignalTitleTerms
              .filter((term) => matchesTerm(titleText, term))
              .map((term) => ({ term, inputFields: ["title"] })),
            contentEvidence: (rule.profileSignalContentTerms || [])
              .filter((term) => matchesTerm(text, term))
              .map((term) => ({ term, inputFields: matchedInputFields(term, evidenceFields.local, text, "combined_local") })),
          });
        });
      }
      return includedSignals;
    }
    if (includeProvenance) {
      (rule.profileSignals || []).forEach((profileId) => profileSignalEvidence.push({
        ruleId: rule.id,
        profileId,
        included: true,
        gate: "rule_match",
      }));
    }
    return rule.profileSignals || [];
  })));

  const classification = {
    topic: pickTopic(topic, matchedRules, sourceText),
    semanticTags,
    domains,
    profileSignals,
    classifications: matchedRules.map((rule) => rule.id),
  };
  if (!includeProvenance) return classification;

  const topicDecision = (() => {
    const normalizedTopic = normalize(topic).trim();
    const banknoteRule = matchedRules.find((rule) => rule.id === "banknotes");
    const sourceEvidence = (banknoteRule?.sourceTerms || [])
      .filter((term) => matchesTerm(sourceText, term))
      .map((term) => ({
        term,
        inputFields: matchedInputFields(term, evidenceFields.source, sourceText, "combined_source"),
      }));
    const currentTopicMatchesBanknotes = normalizedTopic === "banknotes";
    const banknoteTopicEvidence = { sourceEvidence, currentTopicMatchesBanknotes };
    if (banknoteRule && (sourceEvidence.length || currentTopicMatchesBanknotes)) {
      return { kind: "banknotes_source_or_current_topic", ruleId: "banknotes", ...banknoteTopicEvidence };
    }
    const strongest = matchedRules.find((rule) => rule.topic);
    if (strongest) return { kind: "matched_topic", ruleId: strongest.id };
    if (normalizedTopic && !GENERIC_SOURCE_TOPICS.has(normalizedTopic)) return { kind: "retained_current_topic" };
    return { kind: "fallback_current_or_general" };
  })();

  return {
    ...classification,
    provenance: {
      rules: matchedEntries.map(({ rule, score, contributions }) => ({
        ruleId: rule.id,
        score,
        contributions,
      })),
      rejectedConditions: ruleEntries.flatMap(({ rule, rejectedConditions = [] }) =>
        rejectedConditions.map((condition) => ({ ruleId: rule.id, ...condition }))),
      keywordDomainOnly: keywordDomainRules.flatMap((rule) => (rule.keywordDomainTerms || [])
        .filter((term) => normalizedKeywords.some((keyword) => normalize(keyword).trim() === normalize(term).trim()))
        .map((term) => ({
          ruleId: rule.id,
          term,
          inputFields: ["keywords"],
          contribution: 0,
          domains: rule.domains || [],
        }))),
      profileSignals: profileSignalEvidence,
      topic: { result: classification.topic, ...topicDecision },
    },
  };
}

export function classifyArticleForIngest(input = {}) {
  return classifyArticle(input);
}

export function explainArticleClassification(input = {}) {
  return classifyArticle(input, true);
}
