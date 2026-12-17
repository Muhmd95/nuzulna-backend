import { randomUUID } from 'node:crypto';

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

const EGYPT_GOV_CODES = ['01', '02', '12', '13', '14', '21', '22', '23'];

/**
 * Builds a valid 14-digit Egyptian National ID matching parseEgyptianNationalId().
 * Index 12 (13th digit): odd = male, even = female.
 */
export function generateEgyptianNationalId({
  index,
  year,
  month,
  day,
  gender,
}) {
  const century = year >= 2000 ? '3' : '2';
  const yy = String(year % 100).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const gov = EGYPT_GOV_CODES[index % EGYPT_GOV_CODES.length];
  const seq = String((100 + index) % 1000).padStart(3, '0');
  const baseGenderDigit = ((index * 2) % 10) & ~1;
  const genderDigit = gender === 'male' ? baseGenderDigit + 1 : baseGenderDigit;
  const checkDigit = (index * 7 + year + month + day) % 10;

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
];

export const LANDLORD_AGENCIES = [
  'Zamalek Residences',
  'Maadi Homes Realty',
  'New Cairo Living',
  'Nile View Properties',
  'Alexandria Coast Stays',
  'Sheikh Zayed Estates',
  'Cairo Student Housing Co.',
  'Heliopolis Urban Flats',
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
];

export const UNIVERSITIES_SEED = [
  {
    university_id: randomUUID(),
    name: 'Cairo University',
    city: 'Giza',
    website: 'https://cu.edu.eg',
    campuses: [
      {
        campus_name: 'Main Giza Campus',
        street_address: '1 Gamaa Street, Orman, Giza',
      },
      {
        campus_name: 'Sheikh Zayed Branch',
        street_address: 'Central Axis, Sheikh Zayed City, Giza',
      },
    ],
  },
  {
    university_id: randomUUID(),
    name: 'Ain Shams University',
    city: 'Cairo',
    website: 'https://www.asu.edu.eg',
    campuses: [
      {
        campus_name: 'Abbassia Main Campus',
        street_address: 'El-Khalifa El-Maamoun St, Abbassia, Cairo',
      },
    ],
  },
  {
    university_id: randomUUID(),
    name: 'The American University in Cairo',
    city: 'Cairo',
    website: 'https://www.aucegypt.edu',
    campuses: [
      {
        campus_name: 'New Cairo Campus',
        street_address: 'AUC Avenue, Fifth Settlement, New Cairo',
      },
      {
        campus_name: 'Tahrir Campus',
        street_address: '113 Kasr El Aini St, Downtown, Cairo',
      },
    ],
  },
  {
    university_id: randomUUID(),
    name: 'German University in Cairo',
    city: 'Cairo',
    website: 'https://www.guc.edu.eg',
    campuses: [
      {
        campus_name: 'New Cairo Campus',
        street_address: 'Main Entrance El Tagamoa El Khames, New Cairo',
      },
    ],
  },
  {
    university_id: randomUUID(),
    name: 'Alexandria University',
    city: 'Alexandria',
    website: 'https://alexu.edu.eg',
    campuses: [
      {
        campus_name: 'El-Shatby Campus',
        street_address: '22 El-Guish Rd, El-Shatby, Alexandria',
      },
    ],
  },
  {
    university_id: randomUUID(),
    name: 'Nile University',
    city: 'Giza',
    website: 'https://www.nu.edu.eg',
    campuses: [
      {
        campus_name: 'Sheikh Zayed Campus',
        street_address: '26th of July Corridor, Sheikh Zayed, Giza',
      },
    ],
  },
];

/**
 * Formats an Egyptian mobile number guaranteed unique for a given sequential index.
 * Matches E.164-like +201[0125]XXXXXXXX within VARCHAR(20).
 * @param {number} index
 */
export function generateEgyptianPhone(index) {
  const prefixes = ['010', '011', '012', '015'];
  const prefix = prefixes[index % prefixes.length];
  const subscriber = String(10000000 + index * 137).slice(0, 8);
  return `+2${prefix}${subscriber}`;
}
