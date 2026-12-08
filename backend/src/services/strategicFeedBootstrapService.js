import {
  createFeed as createFeedRecord,
  findFeedByName,
  findFeedByRssUrl,
  updateFeed as updateFeedRecord,
} from "../database/feedRepository.js";
import { deleteArticlesByFeedId } from "../database/articleRepository.js";
import {
  isRetiredGenericAggregateRssUrl,
  RETIRED_GENERIC_AGGREGATE_RSS_URLS,
} from "../../../frontend/public/feed-retirement-policy.js";

function buildGoogleNewsRssUrl(query) {
  const encodedQuery = encodeURIComponent(String(query || "").trim());
  return `https://news.google.com/rss/search?q=${encodedQuery}&hl=en-US&gl=US&ceid=US:en`;
}

function buildBingNewsRssUrl(query) {
  const encodedQuery = encodeURIComponent(String(query || "").trim());
  return `https://www.bing.com/news/search?q=${encodedQuery}&format=rss`;
}

const PHASE_ONE_STRATEGIC_FEEDS = [
  // ICAO
  {
    name: "ICAO Newsroom",
    topic: "Identity Documents",
    rssUrl: "https://www.icao.int/news",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "ICAO TRIP",
    topic: "Identity Documents",
    rssUrl: "https://www.icao.int/facilitation-programmes/assistance",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "ICAO PKD",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"ICAO PKD"'),
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "ICAO Doc 9303",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Doc 9303"'),
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "ICAO Digital Travel Credential",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Digital Travel Credential"'),
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "ICAO Traveller Identification Programme",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Traveller Identification Programme"'),
    sourceType: "rss",
    phase: "phase1",
  },

  // Residence permits
  {
    name: "GOV.UK News and Communications",
    topic: "Identity Documents",
    rssUrl: "https://www.gov.uk/search/news-and-communications",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Dutch IND Residence Updates",
    topic: "Identity Documents",
    rssUrl: "https://ind.nl/en/news",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Swedish Migration Agency News",
    topic: "Identity Documents",
    rssUrl: "https://www.migrationsverket.se/rss_en",
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "Residence Permit Card",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Residence Permit Card"'),
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "Biometric Residence Permit",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Biometric Residence Permit"'),
    sourceType: "rss",
    phase: "phase1",
  },

  // Border control
  {
    name: "eu-LISA Updates",
    topic: "Identity Documents",
    rssUrl: "https://www.eulisa.europa.eu/news-and-events",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "CBP Newsroom",
    topic: "Identity Documents",
    rssUrl: "https://www.cbp.gov/newsroom/media-releases/all",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "CBP Mobile Passport Control",
    topic: "Identity Documents",
    rssUrl: "https://www.cbp.gov/travel/us-citizens/mobile-passport-control?t=i",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Frontex Newsroom",
    topic: "Identity Documents",
    rssUrl: "https://www.frontex.europa.eu/media-centre/news/news-release/feed",
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "EU Commission Migration and Home Affairs News",
    topic: "Identity Documents",
    rssUrl: "https://home-affairs.ec.europa.eu/news_en",
    sourceType: "website",
    phase: "phase3-government-border-control",
  },
  {
    name: "Europol Newsroom",
    topic: "Identity Documents",
    rssUrl: "https://www.europol.europa.eu/media-press/newsroom",
    sourceType: "website",
    phase: "phase3-government-border-control",
  },
  {
    name: "INTERPOL News",
    topic: "Identity Documents",
    rssUrl: "https://www.interpol.int/en/News-and-Events/News",
    sourceType: "website",
    phase: "phase3-government-border-control",
  },
  {
    name: "TSA Press Releases",
    topic: "Identity Documents",
    rssUrl: "https://www.tsa.gov/news/press/releases",
    sourceType: "website",
    phase: "phase3-government-border-control",
  },
  {
    name: "IRCC Passport and Digital Identity News",
    topic: "Identity Documents",
    rssUrl: "https://api.io.canada.ca/io-server/gc/news/en/v2?dept=departmentofcitizenshipandimmigration&sort=publishedDate&orderBy=desc&publishedDate%3E=2021-07-23&pick=50&format=atom&atomtitle=Immigration,%20Refugees%20and%20Citizenship%20Canada",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "AAMVA News",
    topic: "Identity Documents",
    rssUrl: "https://www.aamva.org/publications-news/aamva-news",
    sourceType: "website",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "European Commission Digital Identity News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://digital-strategy.ec.europa.eu/en/policies/electronic-identification",
    sourceType: "website",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "Entry Exit System",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Entry Exit System"'),
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "Automated Border Control",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('"Automated Border Control"'),
    sourceType: "rss",
    phase: "phase1",
  },

  // Curated Google News discovery feeds. These complement direct sources and
  // remain subject to the normal profile and quality policies.
  {
    name: "Google News - Security Printing for Documents and Banknotes",
    topic: "Shared Security Printing",
    rssUrl: buildGoogleNewsRssUrl('(\"security printing\" OR \"security paper\" OR \"security ink\" OR \"banknote substrate\" OR \"passport personalization\") (passport OR banknote OR \"identity document\")'),
    sourceType: "rss",
    phase: "phase5-curated-google-news-discovery",
  },

  // Industry sources
  {
    name: "Keesing Platform",
    topic: "Identity Documents",
    rssUrl: "https://platform.keesingtechnologies.com/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "ID & Secure Document News",
    topic: "Identity Documents",
    rssUrl: "https://securedocumentnews.com/news/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Regula News",
    topic: "Identity Documents",
    rssUrl: "https://regulaforensics.com/news/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Veridos Press & Media",
    topic: "Identity Documents",
    rssUrl: "https://www.veridos.com/en/about/press-media/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "IN Groupe Newsroom",
    topic: "Identity Documents",
    rssUrl: "https://ingroupe.com/newsroom/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Bundesdruckerei Press Releases",
    topic: "Identity Documents",
    rssUrl: "https://www.bundesdruckerei.de/en/newsroom/press-releases",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "G+D Press Releases",
    topic: "Shared Security Printing",
    rssUrl: "https://www.gi-de.com/en/about-us/press/press-releases",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Crane Currency News & Insights",
    topic: "Banknotes",
    rssUrl: "https://www.cranecurrency.com/news-insights/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "Currency News",
    topic: "Shared Security Printing",
    rssUrl: "https://currency-news.com/rss.xml",
    sourceType: "rss",
    phase: "phase1",
  },
  {
    name: "Optical & Digital Document Security",
    topic: "Shared Security Printing",
    rssUrl: "https://opticaldigitalsecurity.com/feed/",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "International Optical Technologies Association",
    topic: "Shared Security Printing",
    rssUrl: "https://iot-association.org/feed/",
    sourceType: "rss",
    sourceGroup: "Other",
    phase: "phase2-vendor-sources",
  },
  {
    name: "HID Press Releases",
    topic: "Identity Documents",
    rssUrl: "https://newsroom.hidglobal.com/press-releases",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "KURZ Press Releases",
    topic: "Shared Security Printing",
    rssUrl: "https://www.kurz-world.com/en/newsroom/press/",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "OVD Kinegram Insights",
    topic: "Shared Security Printing",
    rssUrl: "https://www.kinegram.com/events-insights/insights",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Louisenthal Press Releases",
    topic: "Shared Security Printing",
    rssUrl: "https://www.louisenthal.com/highlights/news/press-releases",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Koenig & Bauer Newsroom",
    topic: "Shared Security Printing",
    rssUrl: "https://www.koenig-bauer.com/en/newsroom/press-releases",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "IDEMIA Pressroom",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.idemia.com/pressroom",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Thales Digital Identity Newsroom",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://cpl.thalesgroup.com/about-us/newsroom",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "PWPW RSS",
    topic: "Identity Documents",
    rssUrl: "https://www.pwpw.pl/en/rss",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Atlantic Zeiser News",
    topic: "Shared Security Printing",
    rssUrl: "https://www.atlanticzeiser.com/en/news",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Authentix RSS",
    topic: "Shared Security Printing",
    rssUrl: "https://authentix.com/resources/feed/",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Mühlbauer Press",
    topic: "Identity Documents",
    rssUrl: "https://www.muehlbauer.de/news-events/news/",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "passport_authority", "border_control", "security_printer"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Komori America News",
    // The publisher's official RSS includes both commercial-printing and
    // security-printing announcements. Article-level classification decides
    // which industry stories reach the Vendors profile.
    topic: "Commercial & Security Printing",
    rssUrl: "https://www.komori-america.us/komori-in-the-news/rss.xml",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "MaskTech Press",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.masktech.com/Press/60/en",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Cetis RSS",
    topic: "Shared Security Printing",
    rssUrl: "https://www.cetis.si/en/_rss/news",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Demax Holograms News",
    topic: "Shared Security Printing",
    rssUrl: "https://demax-holograms.com/news/",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Daon Resources",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.daon.com/feed/",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "GenKey News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.genkey.com/news/",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Landqart News",
    topic: "Banknotes",
    rssUrl: "https://www.landqart.com/en/stories/news",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "news.notafilia.pl",
    topic: "Banknotes",
    rssUrl: "https://news.notafilia.pl/feed/",
    sourceType: "rss",
    phase: "phase2-vendor-sources",
  },
  {
    name: "POLYVANTIS Press",
    topic: "Shared Security Printing",
    rssUrl: "https://www.polyvantis.com/en/press",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "Linxens News & Events",
    topic: "Identity Documents",
    rssUrl: "https://www.linxens.com/en/news-events",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "VTT News and Stories",
    topic: "Shared Security Printing",
    rssUrl: "https://www.vttresearch.com/en/news-stories/news-and-stories",
    sourceType: "website",
    phase: "phase2-vendor-sources",
  },
  {
    name: "NIST Digital Identity News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.nist.gov/news-events/news/rss.xml",
    sourceType: "rss",
    phase: "phase3-government-border-control",
  },
  {
    name: "ENISA News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.enisa.europa.eu/news",
    sourceType: "website",
    phase: "phase3-government-border-control",
  },
  {
    name: "OpenID Foundation News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://openid.net/feed/",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "GovTech Singapore Digital Identity News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.tech.gov.sg/media/",
    sourceType: "website",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "Hong Kong Immigration Department News",
    topic: "Identity Documents",
    rssUrl: "https://www.immd.gov.hk/eng/press/press_releases.html",
    sourceType: "website",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "Google News - Driver Licence Issuance and Redesign",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('("driver license" OR "driver\'s license" OR "driving licence") (redesign OR new OR rollout OR issuance OR "security features")'),
    sourceType: "rss",
    phase: "phase5-identity-document-news-coverage",
  },
  {
    name: "Google News - New Passports and Redesign",
    topic: "Identity Documents",
    rssUrl: buildGoogleNewsRssUrl('("new passport" OR "passport redesign" OR "passport rollout")'),
    sourceType: "rss",
    phase: "phase5-identity-document-news-coverage",
  },
  {
    name: "Bank of Canada News",
    topic: "Banknotes",
    rssUrl: "https://www.bankofcanada.ca/utility/news/feed/",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "Bank of England News",
    topic: "Banknotes",
    rssUrl: "https://www.bankofengland.co.uk/rss/news",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "European Central Bank Press Releases",
    topic: "Banknotes",
    rssUrl: "https://www.ecb.europa.eu/rss/press.html",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "Reserve Bank of Australia Media Releases",
    topic: "Banknotes",
    rssUrl: "https://www.rba.gov.au/rss/rss-cb-media-releases.xml",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "South African Reserve Bank News",
    topic: "Banknotes",
    rssUrl: "https://www.resbank.co.za/bin/sarb/solr/publications/rss",
    sourceType: "rss",
    phase: "phase4-official-identity-and-banknote-sources",
  },
  {
    name: "SICPA Newsroom",
    topic: "Shared Security Printing",
    rssUrl: "https://www.sicpa.com/all-press-releases",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "IQ Structures Newsroom",
    topic: "Shared Security Printing",
    rssUrl: "https://www.iqstructures.com/en/blog",
    sourceType: "website",
    phase: "phase1",
  },
  {
    name: "SIGNE Security Documents",
    topic: "Shared Security Printing",
    rssUrl: "https://www.signe.es/feed",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer", "passport_authority"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "OFS Security Printing Insights",
    topic: "Shared Security Printing",
    rssUrl: "https://ofs.ch/en/insights",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer", "central_bank", "passport_authority"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Jura Security Printing",
    topic: "Shared Security Printing",
    rssUrl: "https://jura.hu/feed/",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Koenig & Bauer Banknote Solutions",
    topic: "Shared Security Printing",
    rssUrl: "https://banknote-solutions.koenig-bauer.com/en/feed.rss",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer", "central_bank"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Austrian State Printing Office News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.staatsdruckerei.at/en/osd-news/feed",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "passport_authority", "identity_verification"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "AlpVision News",
    topic: "Shared Security Printing",
    rssUrl: "https://alpvision.com/news/",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer", "identity_verification"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "DERMALOG News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.dermalog.com/news",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "identity_verification", "border_control"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "TOPPAN Security News",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://toppansecurity.com/news",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "passport_authority", "security_printer", "identity_verification"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "secunet Press",
    topic: "Digital Identity & Biometrics",
    rssUrl: "https://www.secunet.com/en/about-us/press",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "border_control", "identity_verification"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Foster + Freeman News",
    topic: "Identity Documents",
    rssUrl: "https://fosterfreeman.com/feed/",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "Seprinto & Partners News",
    topic: "Shared Security Printing",
    rssUrl: "https://seprinto-partners.com/feed/",
    sourceType: "rss",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors"],
    phase: "phase2-vendor-sources",
  },
  {
    name: "PPG TESLIN Newsroom",
    topic: "Shared Security Printing",
    // This public newsroom page is backed by PPG's Q4 press-release API. The
    // dedicated extractor keeps only TESLIN document-security announcements.
    rssUrl: "https://news.ppg.com/home/default.aspx",
    sourceType: "website",
    sourceGroup: "Vendors",
    profileAffinities: ["vendors", "security_printer", "passport_authority"],
    phase: "phase2-vendor-sources",
  },
];

const RETIRED_STRATEGIC_FEEDS = [
  {
    // securitydocumentworld.com now redirects to Identity Week and the generic
    // website parser collects its category navigation as if it were articles.
    // Identity Week Press Releases is the maintained, article-level source.
    name: "Security Document World",
    rssUrl: "https://www.securitydocumentworld.com/",
    purgeArticles: true,
  },
  {
    name: "Bangko Sentral ng Pilipinas Media Releases",
    rssUrl: "https://www.bsp.gov.ph/_layouts/15/listfeed.aspx?List=9b0a2117-49d8-4e96-80ba-8651a0e3e17a&View=8c968884-887d-4d63-8c00-ba05ea3c2d93",
  },
  {
    name: "Bing Mirror - drivers license",
    rssUrl: buildBingNewsRssUrl('"drivers license"'),
  },
  {
    name: "Bing Mirror - new passport",
    rssUrl: buildBingNewsRssUrl('"new passport"'),
  },
  {
    name: "Bing Mirror - OVD",
    rssUrl: buildBingNewsRssUrl('"OVD"'),
  },
  {
    name: "Bing Mirror - DOVID",
    rssUrl: buildBingNewsRssUrl('"DOVID"'),
  },
  {
    name: "Bing Mirror - micro optics",
    rssUrl: buildBingNewsRssUrl('"micro optics"'),
  },
  {
    name: "Bing Mirror - secure document",
    rssUrl: buildBingNewsRssUrl('"secure document"'),
  },
  {
    name: "Bing Mirror - security printing",
    rssUrl: buildBingNewsRssUrl('"security printing"'),
  },
  {
    name: "Bing Mirror - commemorative banknote",
    rssUrl: buildBingNewsRssUrl('"commemorative banknote"'),
  },
  {
    name: "Google News - Security Features for Documents and Banknotes",
  },
  {
    name: "Google News - Document Fraud and Counterfeit Passports",
  },
  {
    name: "Bing News - De La Rue Banknotes",
    rssUrl: buildBingNewsRssUrl('"De La Rue" banknotes'),
  },
  {
    name: "Bing News - Crane Currency Banknotes",
    rssUrl: buildBingNewsRssUrl('"Crane Currency" banknotes'),
  },
  {
    name: "Bing News - Banknote Security Printing",
    rssUrl: buildBingNewsRssUrl('"security printing" banknotes'),
  },
  {
    name: "Bing News - Banknote Withdrawal",
    rssUrl: buildBingNewsRssUrl('"banknote withdrawal" "central bank"'),
  },
  {
    name: "Bing News - New Banknote Central Bank",
    rssUrl: buildBingNewsRssUrl('"new banknote" "central bank"'),
  },
  {
    name: "Bing News - Passport Security Features",
    rssUrl: buildBingNewsRssUrl('"passport" "security features"'),
  },
  {
    name: "Bing News - ePassport Border Control",
    rssUrl: buildBingNewsRssUrl('"e-passport" "border control"'),
  },
  {
    name: "Bing News - National ID Card",
    rssUrl: buildBingNewsRssUrl('"national ID card"'),
  },
  {
    name: "Bing News - Digital Identity Wallet",
    rssUrl: buildBingNewsRssUrl('"digital identity wallet"'),
  },
  {
    name: "Bing News - Identity Verification Liveness",
    rssUrl: buildBingNewsRssUrl('"identity verification" liveness'),
  },
  {
    name: "Bing News - IDEMIA Public Security",
    rssUrl: buildBingNewsRssUrl('"IDEMIA" "public security"'),
  },
  {
    name: "Bing News - IN Groupe Identity",
    rssUrl: buildBingNewsRssUrl('"IN Groupe" identity'),
  },
  {
    name: "Bing News - Bundesdruckerei Identity Documents",
    rssUrl: buildBingNewsRssUrl('"Bundesdruckerei" "identity documents"'),
  },
  {
    name: "Bing News - Hologram Security Document",
    rssUrl: buildBingNewsRssUrl('"hologram" "security document"'),
  },
  {
    name: "Bing News - Polycarbonate Identity Card",
    rssUrl: buildBingNewsRssUrl('"polycarbonate" "identity card"'),
  },
  {
    name: "Bing News - DOVID Security Feature",
    rssUrl: buildBingNewsRssUrl('"DOVID" "security feature"'),
  },
  {
    name: "Cetis RSS",
    rssUrl: "http://www.cetis.si/?mod=aktualno&action=rss&lang=en",
  },
  {
    name: "Security Foiling RSS",
    rssUrl: "https://www.securityfoiling.com/feed/",
  },
  {
    name: "SICPA RSS",
    rssUrl: "https://www.sicpa.com/rss.xml",
  },
  {
    name: "Swedish Migration Agency Residence Permit Cards",
    rssUrl: "https://www.migrationsverket.se/en/word-explanations/residence-permit-cards.html",
  },
  {
    name: "SURYS RSS",
    rssUrl: "https://surys.com/feed/",
  },
  {
    name: "SURYS Newsroom",
    rssUrl: "https://surys.com/surys-blog/",
  },
  {
    name: "Thales",
    rssUrl: "https://www.thalesgroup.com/rss.xml",
  },
  {
    name: "UKVI BRP and BRC Guidance",
    rssUrl: "https://www.gov.uk/search/news-and-communications?keywords=biometric+residence+permit&organisations%5B%5D=uk-visas-and-immigration&parent=uk-visas-and-immigration",
  },
  {
    name: "UKVI Biometric Residence Permits",
    rssUrl: "https://www.gov.uk/search/news-and-communications?organisations%5B%5D=uk-visas-and-immigration&parent=uk-visas-and-immigration",
  },
];

export async function retireExactGenericAggregateFeeds({
  findFeedByRssUrl: findByRssUrl = findFeedByRssUrl,
  updateFeedRecord: updateRecord = updateFeedRecord,
} = {}) {
  let retired = 0;
  let failed = 0;

  for (const rssUrl of RETIRED_GENERIC_AGGREGATE_RSS_URLS) {
    try {
      const existing = await findByRssUrl(rssUrl);
      if (!existing || existing.isActive === false) {
        continue;
      }

      await updateRecord(existing.id, {
        isActive: false,
        lastStatus: "idle",
        lastError: null,
      });
      retired += 1;
      console.log(`[strategic-feeds] retired exact generic aggregate feed rssUrl=${rssUrl}`);
    } catch (error) {
      failed += 1;
      console.error(
        `[strategic-feeds] Failed to retire exact generic aggregate feed (${rssUrl}):`,
        error?.stack || error
      );
    }
  }

  return { retired, failed };
}

export async function retireStrategicFeeds({
  definitions = RETIRED_STRATEGIC_FEEDS,
  findFeedByRssUrl: findByRssUrl = findFeedByRssUrl,
  updateFeedRecord: updateRecord = updateFeedRecord,
  deleteArticlesByFeedId: deleteByFeedId = deleteArticlesByFeedId,
} = {}) {
  let retired = 0;
  let failed = 0;

  for (const definition of definitions) {
    try {
      if (!definition || typeof definition.name !== "string" || definition.name.length === 0
        || typeof definition.rssUrl !== "string" || definition.rssUrl.length === 0) {
        failed += 1;
        console.error("[strategic-feeds] Failed to retire incomplete strategic feed definition");
        continue;
      }
      const existing = await findByRssUrl(definition.rssUrl);
      if (!existing || existing.name !== definition.name || existing.rssUrl !== definition.rssUrl
        || existing.isActive === false) {
        continue;
      }

      await updateRecord(existing.id, {
        isActive: false,
        lastStatus: "idle",
        lastError: null,
      });
      if (definition.purgeArticles === true) {
        const deletedArticles = await deleteByFeedId(existing.id);
        console.log(
          `[strategic-feeds] retired name=${definition.name} purgedArticles=${deletedArticles}`
        );
      }
      retired += 1;
    } catch (error) {
      failed += 1;
      console.error(
        `[strategic-feeds] Failed to retire ${definition.name} (${definition.rssUrl}):`,
        error?.stack || error
      );
    }
  }

  return { retired, failed };
}

export async function ensureStrategicFeeds() {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  let retired = 0;
  const feedsNeedingInitialSync = [];

  const exactGenericRetirement = await retireExactGenericAggregateFeeds();
  retired += exactGenericRetirement.retired;
  failed += exactGenericRetirement.failed;

  const strategicRetirement = await retireStrategicFeeds();
  retired += strategicRetirement.retired;
  failed += strategicRetirement.failed;

  for (const definition of PHASE_ONE_STRATEGIC_FEEDS) {
    try {
      if (isRetiredGenericAggregateRssUrl(definition.rssUrl)) {
        skipped += 1;
        console.log(`[strategic-feeds] skipped retired generic aggregate feed rssUrl=${definition.rssUrl}`);
        continue;
      }
      const existingByUrl = await findFeedByRssUrl(definition.rssUrl);
      const existing = existingByUrl || await findFeedByName(definition.name);
      if (!existing) {
        const createdFeed = await createFeedRecord({
          name: definition.name,
          topic: definition.topic,
          rssUrl: definition.rssUrl,
          sourceType: definition.sourceType,
          ...(Object.prototype.hasOwnProperty.call(definition, "sourceGroup")
            ? { sourceGroup: definition.sourceGroup }
            : {}),
          ...(Object.prototype.hasOwnProperty.call(definition, "profileAffinities")
            ? { profileAffinities: definition.profileAffinities }
            : {}),
          isActive: true,
        });
        feedsNeedingInitialSync.push(createdFeed);
        console.log(
          `[strategic-feeds] created name=${definition.name} sourceType=${definition.sourceType} rssUrl=${definition.rssUrl}`
        );
        created += 1;
        continue;
      }

      const needsUpdate =
        existing.name !== definition.name ||
        existing.topic !== definition.topic ||
        existing.rssUrl !== definition.rssUrl ||
        existing.sourceType !== definition.sourceType ||
        (Object.prototype.hasOwnProperty.call(definition, "sourceGroup") &&
          existing.sourceGroup !== definition.sourceGroup) ||
        (Object.prototype.hasOwnProperty.call(definition, "profileAffinities") &&
          JSON.stringify(existing.profileAffinities || []) !== JSON.stringify(definition.profileAffinities)) ||
        existing.isActive !== true;

      if (!needsUpdate) {
        if (existing.isActive !== false && !existing.lastFetchedAt) {
          feedsNeedingInitialSync.push(existing);
          console.log(
            `[strategic-feeds] initial-sync-pending name=${existing.name} sourceType=${existing.sourceType} feedId=${existing.id} rssUrl=${existing.rssUrl}`
          );
        }
        skipped += 1;
        continue;
      }

      const updatedFeed = await updateFeedRecord(existing.id, {
        name: definition.name,
        topic: definition.topic,
        rssUrl: definition.rssUrl,
        sourceType: definition.sourceType,
        ...(Object.prototype.hasOwnProperty.call(definition, "sourceGroup")
          ? { sourceGroup: definition.sourceGroup }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(definition, "profileAffinities")
          ? { profileAffinities: definition.profileAffinities }
          : {}),
        isActive: true,
      });
      if (updatedFeed?.isActive !== false && !updatedFeed?.lastFetchedAt) {
        feedsNeedingInitialSync.push(updatedFeed);
      }
      console.log(
        `[strategic-feeds] updated name=${definition.name} sourceType=${definition.sourceType} feedId=${existing.id} rssUrl=${definition.rssUrl}`
      );
      updated += 1;
    } catch (error) {
      failed += 1;
      console.error(
        `[strategic-feeds] Failed to ensure ${definition.name} (${definition.rssUrl}):`,
        error?.stack || error
      );
    }
  }

  console.log(
    `[strategic-feeds] Phase 1 feed bootstrap complete: created=${created} updated=${updated} skipped=${skipped} retired=${retired} failed=${failed}`
  );

  return {
    created,
    updated,
    skipped,
    retired,
    failed,
    feedsNeedingInitialSync,
  };
}
