/**
 * Company content shipped with the bot.
 *
 * It is used only until an administrator changes the content in the admin
 * panel; saved content always takes priority. Everything here must be a fact
 * the company has published or confirmed. Leave a value empty when it is not
 * confirmed: the bot hides empty fields.
 */

const FOUNDER_TITLE = "Co-Founder & Co-Chief Executive Officer (Co-CEO)";

/** Both founders share one title constant so their positions cannot drift apart. */
const FOUNDERS = [
  { id: "founder_yihune_belay", name: "Yihune Belay" },
  { id: "founder_burka_darimo", name: "Burka Darimo" },
];

const CATEGORY_SOFTWARE = "Software Development";
const CATEGORY_ECOMMERCE = "E-commerce Solutions";
const CATEGORY_AUTOMATION = "Business Automation";
const CATEGORY_INNOVATION = "Digital Innovation";

function service(id, name, category, description, features) {
  return {
    id,
    name,
    category,
    description,
    features,
    pricingModel: "quote",
    startingPrice: null,
    currency: "USD",
    estimatedDays: null,
    isActive: true,
    isFeatured: false,
  };
}

const DEFAULT_SERVICES = [
  service("srv_web_dev", "Website Development", CATEGORY_SOFTWARE,
    "Company websites that present your business clearly and work well on phones and computers.",
    ["Responsive design", "Content structured around your services"]),
  service("srv_web_apps", "Web Applications", CATEGORY_SOFTWARE,
    "Browser-based systems with user accounts, business data and an administration area.",
    ["Frontend and backend development", "Database design"]),
  service("srv_mobile_apps", "Mobile Applications", CATEGORY_SOFTWARE,
    "Cross-platform mobile applications for Android and iOS.",
    ["One codebase for both platforms", "Offline-first options with data synchronization"]),
  service("srv_custom_software", "Custom Software Systems", CATEGORY_SOFTWARE,
    "Software designed around the way your organization already works.",
    ["Requirements analysis", "Built to your workflow"]),

  service("srv_online_stores", "Online Stores", CATEGORY_ECOMMERCE,
    "Online stores for presenting products and receiving customer orders.",
    ["Product catalog", "Order management"]),
  service("srv_marketplaces", "Marketplace Platforms", CATEGORY_ECOMMERCE,
    "Multi-vendor platforms that connect buyers and sellers.",
    ["Multi-seller catalogs", "Seller, buyer and administrator access"]),
  service("srv_digital_commerce", "Digital Commerce Solutions", CATEGORY_ECOMMERCE,
    "Systems that help a business manage its products, orders and customers digitally.",
    ["Merchant operations tools", "Product approval and fulfilment"]),

  service("srv_pos", "POS and Sales Management", CATEGORY_AUTOMATION,
    "Point-of-sale systems for recording sales and following daily performance.",
    ["Works online and offline", "Data synchronization when connected"]),
  service("srv_restaurant", "Restaurant and Café Management", CATEGORY_AUTOMATION,
    "Management systems for the daily operations of restaurants and cafés.",
    ["Works online and offline", "Data synchronization when connected"]),
  service("srv_inventory", "Inventory and Stock Management", CATEGORY_AUTOMATION,
    "Stock control systems that show what you have and what has moved.",
    ["Works online and offline", "Data synchronization when connected"]),
  service("srv_billing", "Billing and Business Management", CATEGORY_AUTOMATION,
    "Systems for billing, record keeping and everyday business management.",
    ["Automated receipts", "Centralized business records"]),

  service("srv_integrations", "System Integrations", CATEGORY_INNOVATION,
    "Connections between the systems your business already uses, so information is entered once.",
    ["API development", "Data synchronization"]),
  service("srv_transformation", "Digital Transformation", CATEGORY_INNOVATION,
    "Support for moving from manual records to digital systems.",
    ["Migration from manual tracking", "Automated inventory or POS adoption"]),
  service("srv_custom_solutions", "Custom Digital Solutions", CATEGORY_INNOVATION,
    "Solutions for business needs that a standard product does not cover.",
    ["Requirements analysis", "Tailored design"]),
];

/**
 * Services to show first for each type of business. The names are in the
 * "business" section of src/i18n. Services that are hidden or deleted are left out.
 */
const BUSINESS_TYPES = {
  retail: ["srv_pos", "srv_inventory", "srv_online_stores", "srv_billing"],
  restaurant: ["srv_restaurant", "srv_pos", "srv_inventory"],
  wholesale: ["srv_inventory", "srv_billing", "srv_marketplaces"],
  office: ["srv_web_dev", "srv_custom_software", "srv_billing", "srv_integrations"],
  organization: ["srv_web_dev", "srv_custom_software", "srv_transformation"],
  startup: ["srv_mobile_apps", "srv_web_apps", "srv_custom_solutions"],
};

const DEFAULT_PORTFOLIO = [
  {
    id: "port_ariiti_market",
    title: "Ariiti Market",
    category: CATEGORY_ECOMMERCE,
    description:
      "Our flagship multi-vendor digital commerce and logistics platform. It is designed to streamline local trade, merchant catalog management and urban delivery coordination, with separate applications for buyers, sellers, riders and administrators.",
    techStack: "React, React Native, PostgreSQL, MongoDB, Redis",
    liveUrl: "",
    githubUrl: "https://github.com/AriitiMarket",
    isActive: true,
  },
  {
    // Shared on the official channel, but not confirmed as a company project.
    // It stays hidden until an administrator publishes it.
    id: "port_burka_exam",
    title: "Burka Exam",
    category: "Education",
    description:
      "An exam preparation platform for the Ethiopian University Entrance Exam, with an Android application that works offline.",
    techStack: "React Native, React, Node.js, MongoDB",
    liveUrl: "https://t.me/Burka_Exam",
    githubUrl: "",
    isActive: false,
  },
];

const DEFAULT_COMPANY = {
  name: "Ariiti Tech",
  legalName: "Ariiti Technologies",
  positioning: "Business Technology Partner & Digital Solutions Provider",
  brandMessage: "Building digital solutions for better businesses.",
  description:
    "Ariiti Tech provides software development, digital products, e-commerce solutions, and business automation systems to help businesses and individuals improve their operations through technology.",
  tagline: "Building digital solutions for better businesses.",

  about:
    "Ariiti Tech is an Ethiopian technology company that provides software development, mobile applications, digital commerce solutions and business management systems. Our solutions are designed to work online and offline, so that businesses can operate efficiently in a growing digital economy.",
  aboutOr:
    "Ariiti Tech dhaabbata teeknooloojii Itoophiyaa kan misooma sooftiweerii, appii moobaayilaa, furmaata daldala dijitaalaa fi sirna bulchiinsa daldalaa dhiyeessudha. Furmaanni keenya intarneetii waliinis ta'e intarneetii malee akka hojjetaniif kan qophaa'anidha.",
  aboutAm:
    "አሪቲ ቴክ የሶፍትዌር ልማት፣ የሞባይል መተግበሪያዎች፣ የዲጂታል ንግድ መፍትሄዎች እና የንግድ ሥራ አስተዳደር ሲስተሞችን የሚያቀርብ የኢትዮጵያ የቴክኖሎጂ ኩባንያ ነው። መፍትሄዎቻችን በኢንተርኔትም ሆነ ያለ ኢንተርኔት እንዲሠሩ ተደርገው የተዘጋጁ ናቸው።",

  mission:
    "To turn real-world operational challenges into clean, accessible digital platforms with measurable business impact.",
  missionOr:
    "Rakkoolee hojii qabatamaa gara dijitaalaa salphaa, qulqulluu fi bu'aa daldalaa safaramuu danda'u qabutti jijjiiruu.",
  missionAm:
    "በተግባር የሚያጋጥሙ የሥራ ችግሮችን ወደ ቀላል፣ ተደራሽ እና ሊለካ የሚችል የንግድ ውጤት ወዳላቸው ዲጂታል መድረኮች መቀየር።",

  vision:
    "To become a recognized standard for dependable software, multi-vendor commerce ecosystems and business operational tools.",
  visionOr:
    "Sooftiweerii amanamaa, sirna daldalaa gurgurtoota hedduu fi meeshaalee hojii daldalaa keessatti sadarkaa beekamaa ta'uu.",
  visionAm:
    "በአስተማማኝ ሶፍትዌር፣ በብዙ ሻጮች የንግድ መድረኮች እና በንግድ ሥራ መሣሪያዎች እውቅና ያለው መለኪያ መሆን።",

  values: "Innovation\nReliability\nCreativity\nTeamwork\nCustomer satisfaction",
  valuesOr: "Kalaqa\nAmanamummaa\nUumummaa\nHojii garee\nItti quufinsa maamilaa",
  valuesAm: "ፈጠራ\nአስተማማኝነት\nየፈጠራ ችሎታ\nየቡድን ሥራ\nየደንበኛ እርካታ",

  email: "",
  phone: "+251987414282",
  telegram: "@aritiiteck",
  telegramContact: "@Yihun2bel",
  website: "",
  location: "Addis Ababa, Ethiopia",
  operatingHours: "Mon-Fri 8:30 AM - 5:30 PM EAT",
  branding: { primaryColor: "#093053", secondaryColor: "#FFFFFF" },
};

const DEFAULT_WELCOME = {
  english:
    "*Welcome to Ariiti Tech*\n\n" +
    "This is the official digital communication channel of Ariiti Tech, your business technology partner and digital solutions provider.\n\n" +
    "Here you can learn about our company, explore our services and projects, read announcements, and contact our team for support.\n\n" +
    "Please choose an option below.",
  oromo:
    "*Baga gara Ariiti Tech nagaan dhuftan*\n\n" +
    "Kun karaa quunnamtii dijitaalaa ofiisalaa Ariiti Tech, hiriyaa teeknooloojii daldalaa fi dhiyeessaa furmaata dijitaalaa keessaniiti.\n\n" +
    "Asitti waa'ee dhaabbata keenyaa baruu, tajaajilaa fi pirojektoota keenya ilaaluu, beeksisa dubbisuu, akkasumas deeggarsa argachuuf garee keenya quunnamuu dandeessu.\n\n" +
    "Maaloo filannoo armaan gadii keessaa filadhaa.",
  amharic:
    "*ወደ አሪቲ ቴክ (Ariiti Tech) እንኳን በደህና መጡ*\n\n" +
    "ይህ የንግድ ሥራ ቴክኖሎጂ አጋርዎ እና የዲጂታል መፍትሄዎች አቅራቢ የሆነው የአሪቲ ቴክ ይፋዊ የዲጂታል መገናኛ መስመር ነው።\n\n" +
    "እዚህ ስለ ኩባንያችን መረጃ ማግኘት፣ አገልግሎቶቻችንን እና ፕሮጀክቶቻችንን መመልከት፣ ማስታወቂያዎችን ማንበብ እና ለድጋፍ ቡድናችንን ማነጋገር ይችላሉ።\n\n" +
    "እባክዎ ከታች ካሉት አማራጮች አንዱን ይምረጡ።",
};

const DEFAULT_SOCIAL_LINKS = [
  { name: "Facebook", url: "https://www.facebook.com/profile.php?id=61596506150647", icon: "" },
  { name: "GitHub", url: "https://github.com/AriitiMarket", icon: "" },
];

const DEFAULT_CHANNEL_LINKS = [
  { name: "Ariiti Tech on Telegram", url: "https://t.me/aritiiteck", icon: "" },
];

/**
 * Values shipped by earlier versions that were wrong or could not be confirmed.
 * When saved configuration still holds one of these exact values, it is replaced.
 * Anything an administrator typed is never touched.
 */
const RETIRED_COMPANY_VALUES = {
  legalName: ["Ariiti Technologies PLC"],
  email: ["contact@ariititech.com", "contact@arititech.com"],
  website: ["https://ariiti.com", "https://ariti.com"],
  telegram: ["@AriitiTech"],
  about: [
    "Ariiti Tech is a premier business technology partner and digital solutions provider. We deliver enterprise-grade software development, innovative digital products, robust e-commerce solutions, and high-impact business automation systems that empower modern enterprises.",
    "Ariiti Tech is a premier business technology partner and digital solutions provider. We deliver enterprise-grade software development, innovative digital products, robust e-commerce solutions, and high-impact business automation systems.",
  ],
  aboutOr: [
    "Ariiti Tech hiriyaa teeknoolojii daldalaa fi dhiheessaa furmaata dijitaalaati. Misoonsa software qulqullina olaanaa, oomishaalee dijitaalaa, e-commerce, fi sirnaalee automation daldalaa ammayyeessan ni dhiheessa.",
  ],
  aboutAm: [
    "አሪቲ ቴክ (Ariiti Tech) አስተማማኝ የቢዝነስ ቴክኖሎጂ አጋር እና የዲጂታል መፍትሄዎች አቅራቢ ድርጅት ነው። ዘመናዊ የሶፍትዌር ልማት፣ የዲጂታል ምርቶች፣ የኢ-ኮሜርስ መድረኮች እና የቢዝነስ አውቶሜሽን ሲስተሞችን በማቅረብ ድርጅቶች በቴክኖሎጂ ስራቸውን እንዲያሳድጉ ይረዳል።",
  ],
};

const RETIRED_LINKS = [
  "https://www.linkedin.com/company/ariiti-tech",
  "https://github.com/yihune1234",
  "https://twitter.com/AriitiTech",
  "https://facebook.com/AriitiTech",
  "https://t.me/AriitiTech",
  "https://t.me/AriitiTechUpdates",
];

/** How the previous default welcome messages began. Used to recognise unedited copies. */
const RETIRED_WELCOME_PREFIXES = {
  english: "Welcome to *Ariiti Tech* — Your Business Technology Partner",
  oromo: "Baga gara *Ariiti Tech* nagaan dhuftan — Hiriyaa Teeknoolojii",
  amharic: "እንኳን ወደ *አሪቲ ቴክ (Ariiti Tech)* በደህና መጡ — የቢዝነስ ቴክኖሎጂ አጋርዎ",
};

module.exports = {
  FOUNDER_TITLE,
  FOUNDERS,
  SERVICE_CATEGORIES: [CATEGORY_SOFTWARE, CATEGORY_ECOMMERCE, CATEGORY_AUTOMATION, CATEGORY_INNOVATION],
  DEFAULT_SERVICES,
  BUSINESS_TYPES,
  DEFAULT_PORTFOLIO,
  DEFAULT_COMPANY,
  DEFAULT_WELCOME,
  DEFAULT_SOCIAL_LINKS,
  DEFAULT_CHANNEL_LINKS,
  RETIRED_COMPANY_VALUES,
  RETIRED_LINKS,
  RETIRED_WELCOME_PREFIXES,
};
