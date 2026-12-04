import "server-only";
import { cookies } from "next/headers";

/** English-first; Arabic ships for navigation and core marketing copy with full RTL layout. Extend the dictionaries to add languages. */
export const LOCALES = { en: { dir: "ltr", label: "English" }, ar: { dir: "rtl", label: "العربية" } } as const;
export type Locale = keyof typeof LOCALES;

const dict = {
  en: {
    discover: "Discover", podcasts: "Podcasts", influencers: "Influencers", guests: "Guests", brands: "Brands", campaigns: "Campaigns",
    sponsorships: "Sponsorships", pricing: "Pricing", howItWorks: "How it works", login: "Log in", signup: "Join free", dashboard: "Dashboard",
    heroTitle: "Where brands meet creators, podcasts meet sponsors, and experts find their audience.",
    heroSub: "Discover the right podcasts, influencers, guests and brand partners across the UAE — then agree terms, get paid and measure results in one place.",
    findCreators: "Find creators", findSponsors: "Find podcast sponsors", beGuest: "Get featured as a guest", findPodcasts: "Find podcast opportunities",
    footerNote: "UAE-first marketplace for branded media collaborations.", language: "Language",
    nHome: "Home", nCampaigns: "Campaigns", nOpportunities: "Opportunities", nDeals: "Deals", nMessages: "Messages", nBookings: "Bookings", nContacts: "Contacts",
    nEnquiries: "Enquiries", nSaved: "Saved", nPerformance: "Performance", nReports: "Reports", nPayments: "Payments", nAssistant: "Writing assistant", nProfiles: "My profiles",
    nTeam: "Team & organizations", nNotifications: "Notifications", nBilling: "Plan & billing", nSettings: "Settings", actingAs: "Acting as", switchBtn: "Switch",
    discoverMarket: "Discover marketplace →", adminConsole: "Admin console →", logout: "Log out", menu: "Menu",
    welcomeBack: "Welcome back", needsReply: "Needs your reply", activeDeals: "Active deals", profileStrength: "Profile strength", upcomingBookings: "Upcoming bookings", pendingPayouts: "Pending payouts",
    waitingOnYou: "Waiting on you", inProgress: "In progress", respond: "Respond", propose: "Propose", pitch: "Pitch", notRelevant: "Not relevant", getMoreMatches: "Get more matches",
    invitePartners: "Invite partners", newCampaign: "New campaign", browseCampaigns: "Browse campaigns", findPodcastsToPitch: "Find podcasts to pitch", upcoming: "Upcoming",
    campaignsFit: "Campaigns that fit you", allOpportunities: "All opportunities", confirmEmail: "Confirm your email to send proposals and make payments.", resendLink: "Resend link",
    profileNotPublished: "Your profile isn't published yet", publishHint: "Publish to appear in search and to apply or accept bookings.", finishPublish: "Finish & publish",
  },
  ar: {
    discover: "اكتشف", podcasts: "البودكاست", influencers: "المؤثرون", guests: "الضيوف", brands: "العلامات التجارية", campaigns: "الحملات",
    sponsorships: "الرعايات", pricing: "الأسعار", howItWorks: "كيف يعمل", login: "تسجيل الدخول", signup: "انضم مجاناً", dashboard: "لوحة التحكم",
    heroTitle: "حيث تلتقي العلامات التجارية بصنّاع المحتوى، والبودكاست بالرعاة، والخبراء بجمهورهم.",
    heroSub: "اكتشف البودكاست والمؤثرين والضيوف والشركاء المناسبين في الإمارات — ثم اتفق على الشروط واستلم المدفوعات وقِس النتائج في مكان واحد.",
    findCreators: "ابحث عن صنّاع المحتوى", findSponsors: "ابحث عن رعاة للبودكاست", beGuest: "كن ضيفاً", findPodcasts: "فرص البودكاست",
    footerNote: "منصة إماراتية للتعاون الإعلامي بين العلامات التجارية وصنّاع المحتوى.", language: "اللغة",
    nHome: "الرئيسية", nCampaigns: "الحملات", nOpportunities: "الفرص", nDeals: "الصفقات", nMessages: "الرسائل", nBookings: "الحجوزات", nContacts: "جهات الاتصال",
    nEnquiries: "الاستفسارات", nSaved: "المحفوظات", nPerformance: "الأداء", nReports: "التقارير", nPayments: "المدفوعات", nAssistant: "مساعد الكتابة", nProfiles: "ملفاتي",
    nTeam: "الفريق والمؤسسات", nNotifications: "الإشعارات", nBilling: "الخطة والفواتير", nSettings: "الإعدادات", actingAs: "التصرف بصفة", switchBtn: "تبديل",
    discoverMarket: "← استكشف السوق", adminConsole: "← لوحة الإدارة", logout: "تسجيل الخروج", menu: "القائمة",
    welcomeBack: "مرحباً بعودتك", needsReply: "بانتظار ردّك", activeDeals: "صفقات نشطة", profileStrength: "اكتمال الملف", upcomingBookings: "الحجوزات القادمة", pendingPayouts: "مدفوعات قيد الانتظار",
    waitingOnYou: "بانتظارك", inProgress: "قيد التنفيذ", respond: "ردّ", propose: "اقترح", pitch: "قدّم عرضاً", notRelevant: "غير مناسب", getMoreMatches: "احصل على مطابقات أفضل",
    invitePartners: "ادعُ شركاءك", newCampaign: "حملة جديدة", browseCampaigns: "تصفّح الحملات", findPodcastsToPitch: "ابحث عن بودكاست لتقدّم له", upcoming: "القادم",
    campaignsFit: "حملات تناسبك", allOpportunities: "كل الفرص", confirmEmail: "أكّد بريدك الإلكتروني لإرسال العروض وإجراء المدفوعات.", resendLink: "إعادة إرسال الرابط",
    profileNotPublished: "ملفك الشخصي غير منشور بعد", publishHint: "انشره ليظهر في البحث ولتتمكن من التقديم أو قبول الحجوزات.", finishPublish: "أكمل وانشر",
  },
} satisfies Record<Locale, Record<string, string>>;

export type Dict = (typeof dict)["en"];

export async function getLocale(): Promise<Locale> {
  const v = (await cookies()).get("mj_locale")?.value;
  return v === "ar" ? "ar" : "en";
}
export async function t(): Promise<{ locale: Locale; dir: "ltr" | "rtl"; d: Dict }> {
  const locale = await getLocale();
  return { locale, dir: LOCALES[locale].dir, d: dict[locale] };
}
