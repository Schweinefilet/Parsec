// Places to see the night sky from without sharing your own: the way into /sky
// for anyone who says no to the browser's location prompt. Spread over every
// latitude people live at, because latitude is what changes which stars there
// are. Names are written the way each language writes them, so they live here
// rather than in the locale files, where they would be 38 keys of one word.

export const CITIES = [
    { id: 'hanoi', lat: 21.03, lon: 105.85, en: 'Hanoi', vi: 'Hà Nội', ar: 'هانوي' },
    { id: 'hcmc', lat: 10.82, lon: 106.63, en: 'Ho Chi Minh City', vi: 'Thành phố Hồ Chí Minh', ar: 'مدينة هو تشي منه' },
    { id: 'cairo', lat: 30.04, lon: 31.24, en: 'Cairo', vi: 'Cairo', ar: 'القاهرة' },
    { id: 'riyadh', lat: 24.71, lon: 46.68, en: 'Riyadh', vi: 'Riyadh', ar: 'الرياض' },
    { id: 'dubai', lat: 25.2, lon: 55.27, en: 'Dubai', vi: 'Dubai', ar: 'دبي' },
    { id: 'istanbul', lat: 41.01, lon: 28.98, en: 'Istanbul', vi: 'Istanbul', ar: 'إسطنبول' },
    { id: 'london', lat: 51.51, lon: -0.13, en: 'London', vi: 'Luân Đôn', ar: 'لندن' },
    { id: 'paris', lat: 48.86, lon: 2.35, en: 'Paris', vi: 'Paris', ar: 'باريس' },
    { id: 'madrid', lat: 40.42, lon: -3.7, en: 'Madrid', vi: 'Madrid', ar: 'مدريد' },
    { id: 'berlin', lat: 52.52, lon: 13.41, en: 'Berlin', vi: 'Berlin', ar: 'برلين' },
    { id: 'stockholm', lat: 59.33, lon: 18.07, en: 'Stockholm', vi: 'Stockholm', ar: 'ستوكهولم' },
    { id: 'tromso', lat: 69.65, lon: 18.96, en: 'Tromsø', vi: 'Tromsø', ar: 'ترومسو' },
    { id: 'reykjavik', lat: 64.15, lon: -21.94, en: 'Reykjavík', vi: 'Reykjavík', ar: 'ريكيافيك' },
    { id: 'moscow', lat: 55.76, lon: 37.62, en: 'Moscow', vi: 'Mát-xcơ-va', ar: 'موسكو' },
    { id: 'lagos', lat: 6.52, lon: 3.38, en: 'Lagos', vi: 'Lagos', ar: 'لاغوس' },
    { id: 'nairobi', lat: -1.29, lon: 36.82, en: 'Nairobi', vi: 'Nairobi', ar: 'نيروبي' },
    { id: 'cape-town', lat: -33.92, lon: 18.42, en: 'Cape Town', vi: 'Cape Town', ar: 'كيب تاون' },
    { id: 'delhi', lat: 28.61, lon: 77.21, en: 'Delhi', vi: 'Delhi', ar: 'دلهي' },
    { id: 'mumbai', lat: 19.08, lon: 72.88, en: 'Mumbai', vi: 'Mumbai', ar: 'مومباي' },
    { id: 'bangkok', lat: 13.76, lon: 100.5, en: 'Bangkok', vi: 'Băng Cốc', ar: 'بانكوك' },
    { id: 'singapore', lat: 1.35, lon: 103.82, en: 'Singapore', vi: 'Singapore', ar: 'سنغافورة' },
    { id: 'jakarta', lat: -6.21, lon: 106.85, en: 'Jakarta', vi: 'Jakarta', ar: 'جاكرتا' },
    { id: 'beijing', lat: 39.9, lon: 116.41, en: 'Beijing', vi: 'Bắc Kinh', ar: 'بكين' },
    { id: 'seoul', lat: 37.57, lon: 126.98, en: 'Seoul', vi: 'Seoul', ar: 'سيول' },
    { id: 'tokyo', lat: 35.68, lon: 139.69, en: 'Tokyo', vi: 'Tokyo', ar: 'طوكيو' },
    { id: 'sydney', lat: -33.87, lon: 151.21, en: 'Sydney', vi: 'Sydney', ar: 'سيدني' },
    { id: 'auckland', lat: -36.85, lon: 174.76, en: 'Auckland', vi: 'Auckland', ar: 'أوكلاند' },
    { id: 'honolulu', lat: 21.31, lon: -157.86, en: 'Honolulu', vi: 'Honolulu', ar: 'هونولولو' },
    { id: 'los-angeles', lat: 34.05, lon: -118.24, en: 'Los Angeles', vi: 'Los Angeles', ar: 'لوس أنجلوس' },
    { id: 'denver', lat: 39.74, lon: -104.99, en: 'Denver', vi: 'Denver', ar: 'دنفر' },
    { id: 'chicago', lat: 41.88, lon: -87.63, en: 'Chicago', vi: 'Chicago', ar: 'شيكاغو' },
    { id: 'new-york', lat: 40.71, lon: -74.01, en: 'New York', vi: 'New York', ar: 'نيويورك' },
    { id: 'toronto', lat: 43.65, lon: -79.38, en: 'Toronto', vi: 'Toronto', ar: 'تورونتو' },
    { id: 'mexico-city', lat: 19.43, lon: -99.13, en: 'Mexico City', vi: 'Thành phố México', ar: 'مدينة مكسيكو' },
    { id: 'bogota', lat: 4.71, lon: -74.07, en: 'Bogotá', vi: 'Bogotá', ar: 'بوغوتا' },
    { id: 'sao-paulo', lat: -23.55, lon: -46.63, en: 'São Paulo', vi: 'São Paulo', ar: 'ساو باولو' },
    { id: 'buenos-aires', lat: -34.6, lon: -58.38, en: 'Buenos Aires', vi: 'Buenos Aires', ar: 'بوينس آيرس' },
    { id: 'santiago', lat: -33.45, lon: -70.67, en: 'Santiago', vi: 'Santiago', ar: 'سانتياغو' },
];

/** The cities named and ordered for a reader of `code`. */
export const citiesIn = (code, intl) => CITIES
    .map((c) => ({ id: c.id, name: c[code] ?? c.en }))
    .sort((a, b) => a.name.localeCompare(b.name, intl));
