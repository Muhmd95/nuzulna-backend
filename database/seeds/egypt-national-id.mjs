/**
 * Deterministic Mulberry32 PRNG for reproducible seed generation.
 * @param {number} seed
 */
export function createRng(seed = 20261217) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @template T
 * @param {() => number} rng
 * @param {readonly T[]} items
 * @returns {T}
 */
export function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

/**
 * @param {() => number} rng
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

const EGYPT_GOV_CODES = [
  '01',
  '02',
  '03',
  '04',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
  '31',
  '32',
  '33',
  '34',
  '35',
];

/**
 * Builds a valid 14-digit Egyptian National ID matching parseEgyptianNationalId().
 * Uses mixed-radix encoding of `index` across seq (1000), governorate (27),
 * gender slot (5), and check digit (10) — collision-free up to 1,350,000 IDs
 * even on identical birth dates.
 * Index 12 (13th digit): odd = male, even = female.
 */
export function generateEgyptianNationalId({
  index,
  year,
  month,
  day,
  gender,
}) {
  const safeIndex = Math.max(0, Math.floor(index));
  const century = year >= 2000 ? '3' : '2';
  const yy = String(year % 100).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const seq = String(safeIndex % 1000).padStart(3, '0');
  const gov =
    EGYPT_GOV_CODES[Math.floor(safeIndex / 1000) % EGYPT_GOV_CODES.length];
  const genderSlot =
    Math.floor(safeIndex / (1000 * EGYPT_GOV_CODES.length)) % 5;
  const genderDigit = gender === 'male' ? genderSlot * 2 + 1 : genderSlot * 2;
  const checkDigit =
    Math.floor(safeIndex / (1000 * EGYPT_GOV_CODES.length * 5)) % 10;

  return `${century}${yy}${mm}${dd}${gov}${seq}${genderDigit}${checkDigit}`;
}

export const MALE_FIRST_NAMES = [
  'Ahmed',
  'Mohamed',
  'Omar',
  'Youssef',
  'Mostafa',
  'Karim',
  'Tarek',
  'Ziad',
  'Hassan',
  'Khaled',
  'Seif',
  'Ali',
  'Mahmoud',
  'Marwan',
  'Sherif',
  'Hossam',
  'Amr',
  'Adham',
  'Ayman',
  'Basel',
  'Bilal',
  'Fady',
  'George',
  'Hadi',
  'Hazem',
  'Ibrahim',
  'Islam',
  'Kareem',
  'Mazen',
  'Mina',
  'Moamen',
  'Nader',
  'Ramy',
  'Sami',
  'Wael',
  'Yahia',
  'Yassin',
  'Zain',
];

export const FEMALE_FIRST_NAMES = [
  'Nour',
  'Mariam',
  'Salma',
  'Hana',
  'Yara',
  'Farida',
  'Malak',
  'Nadine',
  'Laila',
  'Jana',
  'Dina',
  'Rana',
  'Amina',
  'Habiba',
  'Menna',
  'Yasmin',
  'Aya',
  'Basma',
  'Clara',
  'Dalida',
  'Eman',
  'Farah',
  'Gina',
  'Hagar',
  'Ingy',
  'Jomana',
  'Karma',
  'Lina',
  'Maha',
  'Maya',
  'Mira',
  'Nada',
  'Noha',
  'Rania',
  'Reem',
  'Rowan',
  'Sara',
  'Shahd',
  'Zeina',
];

export const LAST_NAMES = [
  'El-Masry',
  'Hassan',
  'Ibrahim',
  'Abdelrahman',
  'Mansour',
  'El-Sayed',
  'Farouk',
  'Soliman',
  'Nabil',
  'Metwally',
  'Gamal',
  'Ashraf',
  'El-Shenawy',
  'Lotfy',
  'Rashed',
  'Kamel',
  'Shaker',
  'Barakat',
  'Abdelaziz',
  'Amer',
  'Badawy',
  'Bishara',
  'Dawoud',
  'El-Gendy',
  'El-Khatib',
  'El-Shazly',
  'Fathy',
  'Fouad',
  'Gaber',
  'Hafez',
  'Helmy',
  'Kassab',
  'Maher',
  'Morsy',
  'Nassar',
  'Osman',
  'Ragab',
  'Refaat',
  'Sadek',
  'Tawfik',
  'Youssef',
  'Zaki',
];

export const LANDLORD_AGENCIES = [
  'Zamalek Residences',
  'Maadi Homes Realty',
  'New Cairo Living',
  'Nile View Properties',
  'Alexandria Coast Stays',
  'Sheikh Zayed Estates',
  'Cairo Urban Housing Co.',
  'Heliopolis Urban Flats',
  'Pyramid Horizon Realty',
  'Delta Key Properties',
  'Tagamoa Prime Homes',
  'Corniche Living Egypt',
  'Zayed Park Apartments',
  'Dokki Central Estates',
  'Smouha Bay Realty',
  'Capital Nest Properties',
  'Al Rehab Residential',
  'Madinaty Suites Group',
  'Mohandessin Corner Flats',
  'Palm Gate Real Estate',
  'Red Sea & Nile Homes',
  'Garden City Heritage',
  'Sheraton Heights Realty',
  'October Square Housing',
];

export const WORKPLACES = [
  'Cairo University',
  'Ain Shams University',
  'American University in Cairo (AUC)',
  'German University in Cairo (GUC)',
  'Alexandria University',
  'Smart Village Tech Hub',
  'Maadi Technology Park',
  'New Cairo Business District',
  'Nile University',
  'Zewail City',
  'British University in Egypt (BUE)',
  'Vodafone Intelligent Solutions',
  'Orange Digital Center Egypt',
  'Instabug Engineering',
  'Swvl Cairo Office',
  'Commercial International Bank',
  'Misr International University',
  'Alexandria Library Research Center',
  'New Capital Financial District',
  'Cairo Festival City Offices',
];

export const AMENITIES_CATALOG = [
  { name: 'Wi-Fi', category: 'utilities' },
  { name: 'Air Conditioning', category: 'comfort' },
  { name: 'Washing Machine', category: 'appliances' },
  { name: 'Refrigerator', category: 'appliances' },
  { name: 'Water Heater', category: 'utilities' },
  { name: 'Natural Gas', category: 'utilities' },
  { name: 'Elevator', category: 'building' },
  { name: 'Balcony', category: 'comfort' },
  { name: '24/7 Security', category: 'safety' },
  { name: 'Kitchen Appliances', category: 'appliances' },
  { name: 'Microwave', category: 'appliances' },
  { name: 'Smart TV', category: 'comfort' },
  { name: 'Study Desk', category: 'comfort' },
  { name: 'Parking', category: 'building' },
  { name: 'Dishwasher', category: 'appliances' },
  { name: 'High-Speed Fiber', category: 'utilities' },
  { name: 'Gym Access', category: 'building' },
  { name: 'Furnished Kitchen', category: 'appliances' },
];

/**
 * Formats an Egyptian mobile number guaranteed unique for a given sequential index.
 * Matches E.164-like +201[0125]XXXXXXXX within VARCHAR(20) for up to 360M indices.
 * @param {number} index
 */
export function generateEgyptianPhone(index) {
  const safeIndex = Math.max(0, Math.floor(index));
  const prefixes = ['010', '011', '012', '015'];
  const prefix = prefixes[safeIndex % prefixes.length];
  const subscriber = String(
    10000000 + Math.floor(safeIndex / prefixes.length),
  ).padStart(8, '0');
  return `+2${prefix}${subscriber}`;
}
