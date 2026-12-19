/**
 * Egyptian city & neighborhood coordinate registry + multi-schema CSV normalizer.
 */

export const EGYPT_DISTRICTS = [
  // Cairo
  {
    city: 'Cairo',
    neighborhood: 'New Cairo - Fifth Settlement',
    aliases: ['new cairo', '5th settlement', 'fifth settlement', 'tagamoa', 'al tagamoa', 'el tagamoa'],
    lat: 30.0074,
    lon: 31.4913,
    streets: ['90th Street North', '90th Street South', 'El Choueifat Axis', 'El Narges Blvd', 'Katameya Heights Rd'],
    baseRentPerM2: 210,
  },
  {
    city: 'Cairo',
    neighborhood: 'Maadi',
    aliases: ['maadi', 'degla', 'sarayat el maadi', 'zahraa el maadi', 'new maadi'],
    lat: 29.9602,
    lon: 31.2569,
    streets: ['Road 9', 'Road 233', 'Degla Street 218', 'Corniche El Nil Maadi', 'Zahraa El Maadi Main Rd'],
    baseRentPerM2: 220,
  },
  {
    city: 'Cairo',
    neighborhood: 'Zamalek',
    aliases: ['zamalek', 'gezira'],
    lat: 30.0609,
    lon: 31.2197,
    streets: ['26th of July Corridor', 'Brazil Street', 'Hassan Sabry St', 'Mohamed Mazhar St', 'Shagaret El Dor St'],
    baseRentPerM2: 320,
  },
  {
    city: 'Cairo',
    neighborhood: 'Nasr City',
    aliases: ['nasr city', 'madinet nasr', 'abbas el akkad', 'makram ebeid'],
    lat: 30.0561,
    lon: 31.3301,
    streets: ['Abbas El Akkad St', 'Makram Ebeid St', 'Mostafa El Nahhas St', 'Tayaran St', 'Youssef Abbas St'],
    baseRentPerM2: 145,
  },
  {
    city: 'Cairo',
    neighborhood: 'Heliopolis',
    aliases: ['heliopolis', 'masr el gedida', 'korba', 'almaza', 'sheraton'],
    lat: 30.0911,
    lon: 31.3266,
    streets: ['El Merghany St', 'El Thawra St', 'Baghdad St', 'Orouba St', 'El Hegaz St'],
    baseRentPerM2: 190,
  },
  {
    city: 'Cairo',
    neighborhood: 'Madinaty',
    aliases: ['madinaty'],
    lat: 30.0956,
    lon: 31.6431,
    streets: ['B11 South Park Ave', 'Central Spine Rd', 'B6 Garden Blvd', 'Craft Zone Link Rd'],
    baseRentPerM2: 175,
  },
  {
    city: 'Cairo',
    neighborhood: 'El Rehab',
    aliases: ['rehab', 'al rehab', 'el rehab'],
    lat: 30.0601,
    lon: 31.4956,
    streets: ['Talaat Mostafa Axis', 'Al Rehab Gate 6 Rd', 'East Market Blvd', 'Group 92 Street'],
    baseRentPerM2: 185,
  },
  {
    city: 'Cairo',
    neighborhood: 'Mokattam',
    aliases: ['mokattam', 'al mokattam', 'uptown cairo'],
    lat: 30.0112,
    lon: 31.3095,
    streets: ['Street 9 Mokattam', 'Al Nafoura Square Rd', 'Corniche El Mokattam'],
    baseRentPerM2: 130,
  },
  {
    city: 'Cairo',
    neighborhood: 'El Shorouk',
    aliases: ['shorouk', 'al shorouk', 'el shorouk'],
    lat: 30.1219,
    lon: 31.6056,
    streets: ['Gamet El Shorouk Rd', 'Al Horreya Axis', 'Youth District Ave'],
    baseRentPerM2: 115,
  },
  {
    city: 'Cairo',
    neighborhood: 'Downtown Cairo',
    aliases: ['downtown', 'wust el balad', 'garden city', 'abdeen', 'tahrir', 'cairo'],
    lat: 30.0444,
    lon: 31.2357,
    streets: ['Talaat Harb St', 'Kasr El Nil St', 'Kasr El Aini St', 'Champollion St', 'Sherif Pasha St'],
    baseRentPerM2: 170,
  },
  {
    city: 'Cairo',
    neighborhood: 'Obour City',
    aliases: ['obour', 'al obour', 'el obour'],
    lat: 30.2283,
    lon: 31.4799,
    streets: ['Golf City Axis', 'Ahmed Orabi Axis', 'District 1 Main Rd'],
    baseRentPerM2: 95,
  },
  {
    city: 'Cairo',
    neighborhood: 'Mostakbal City',
    aliases: ['mostakbal', 'future city', 'al mostakbal'],
    lat: 30.0955,
    lon: 31.5924,
    streets: ['Bloomfields Central Rd', 'Middle Ring Service Rd', 'Green Spine Blvd'],
    baseRentPerM2: 165,
  },
  {
    city: 'Cairo',
    neighborhood: 'New Administrative Capital',
    aliases: ['new capital', 'administrative capital', 'r7', 'r8'],
    lat: 30.0131,
    lon: 31.7346,
    streets: ['Mohamed Bin Zayed Axis', 'R7 Central Ave', 'Diplomatic Quarter Rd'],
    baseRentPerM2: 185,
  },
  {
    city: 'Cairo',
    neighborhood: 'Shubra',
    aliases: ['shubra', 'shoubra', 'rod el farag'],
    lat: 30.0801,
    lon: 31.2456,
    streets: ['Shubra Street', 'Khouloussy St', 'Teraat El Ismailia Rd'],
    baseRentPerM2: 95,
  },
  {
    city: 'Cairo',
    neighborhood: 'Ain Shams & Abbassia',
    aliases: ['ain shams', 'abbassia', 'el wayli', 'heliopolis border'],
    lat: 30.0725,
    lon: 31.2845,
    streets: ['Ramses Extension St', 'El Khalifa El Maamoun St', 'Lotfy El Sayed St'],
    baseRentPerM2: 110,
  },

  // Giza
  {
    city: 'Giza',
    neighborhood: 'Dokki',
    aliases: ['dokki', 'el dokki', 'al dokki', 'mesaha'],
    lat: 30.0384,
    lon: 31.2121,
    streets: ['Tahrir Street Dokki', 'Mosaddak St', 'Mohi El Din Abou El Ezz St', 'El Mesaha Square Rd'],
    baseRentPerM2: 195,
  },
  {
    city: 'Giza',
    neighborhood: 'Mohandessin',
    aliases: ['mohandessin', 'mohandiseen', 'el mohandessin'],
    lat: 30.0561,
    lon: 31.2019,
    streets: ['Gameat El Dowal El Arabeya St', 'Lebanon St', 'Shehab St', 'Syria St', 'Batal Ahmed Abdel Aziz St'],
    baseRentPerM2: 205,
  },
  {
    city: 'Giza',
    neighborhood: 'Sheikh Zayed',
    aliases: ['sheikh zayed', 'zayed', 'al sheikh zayed', 'beverly hills'],
    lat: 30.0441,
    lon: 30.9781,
    streets: ['26th of July Axis', 'Al Bostan St', 'Beverly Hills Blvd', 'Waslet Dahshour Rd', 'Nuzha Axis'],
    baseRentPerM2: 215,
  },
  {
    city: 'Giza',
    neighborhood: '6th of October',
    aliases: ['6th of october', '6 october', 'october', 'hosary', 'motamayez', 'hadayek october'],
    lat: 29.9723,
    lon: 30.9429,
    streets: ['Central Axis 6th October', 'Al Hosary Square Rd', 'Motamayez District Blvd', 'Wahat Rd'],
    baseRentPerM2: 135,
  },
  {
    city: 'Giza',
    neighborhood: 'Agouza',
    aliases: ['agouza', 'el agouza'],
    lat: 30.0528,
    lon: 31.2143,
    streets: ['El Nil Street Agouza', 'Nawal St', 'El Falaky St'],
    baseRentPerM2: 175,
  },
  {
    city: 'Giza',
    neighborhood: 'Haram & Hadayek El Ahram',
    aliases: ['haram', 'hadayek el ahram', 'faisal', 'pyramids', 'giza'],
    lat: 29.9875,
    lon: 31.1489,
    streets: ['Al Haram St', 'King Faisal St', 'Hadayek El Ahram Gate 1 Rd', 'Tharwat Axis'],
    baseRentPerM2: 105,
  },

  // Alexandria
  {
    city: 'Alexandria',
    neighborhood: 'Smouha',
    aliases: ['smouha', 'semouha'],
    lat: 31.2156,
    lon: 29.9422,
    streets: ['Fawzy Moaz St', 'Victor Emmanuel Square Rd', '14th of May Bridge Rd'],
    baseRentPerM2: 145,
  },
  {
    city: 'Alexandria',
    neighborhood: 'Gleem & San Stefano',
    aliases: ['gleem', 'san stefano', 'zezenia', 'stanley', 'roushdy', 'kafr abdo'],
    lat: 31.2408,
    lon: 29.9631,
    streets: ['El Guish Corniche Rd', 'Abdel Salam Aref St', 'Horeya Rd', 'Kafr Abdo St'],
    baseRentPerM2: 195,
  },
  {
    city: 'Alexandria',
    neighborhood: 'Sidi Gaber & El Shatby',
    aliases: ['sidi gaber', 'shatby', 'el shatby', 'camp caesar', 'ibrahimia', 'cleopatra', 'alexandria'],
    lat: 31.2194,
    lon: 29.9369,
    streets: ['Port Said St', 'El Guish Rd Shatby', 'Sidi Gaber Station Square'],
    baseRentPerM2: 155,
  },
  {
    city: 'Alexandria',
    neighborhood: 'Miami & Sidi Bishr',
    aliases: ['miami', 'sidi bishr', 'mandara', 'montazah', 'borg el arab'],
    lat: 31.2704,
    lon: 29.9983,
    streets: ['Khalid Ibn El Walid St', 'Gamal Abdel Nasser St', 'Corniche Miami Rd'],
    baseRentPerM2: 120,
  },
];

/**
 * Parses an RFC-4180 CSV string into an array of keyed objects.
 * Supports multiline quoted fields and escaped "" quotes.
 * @param {string} csvText
 * @returns {Record<string, string>[]}
 */
export function parseCsv(csvText) {
  const clean = csvText.replace(/^\uFEFF/, '');
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let currentRow = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(field.trim());
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field.trim());
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field.trim());
    rows.push(currentRow);
  }

  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map((h) => h.trim());
  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const values = rows[r];
    if (values.length === 1 && values[0] === '') {
      continue;
    }
    /** @type {Record<string, string>} */
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (key) {
        obj[key] = values[c] ?? '';
      }
    }
    records.push(obj);
  }
  return records;
}

/**
 * Matches raw city/region/compound text to a canonical Egyptian district entry.
 */
export function resolveEgyptDistrict(rawCity, rawNeighborhood, rawCompound, fallbackIndex) {
  const haystack = [rawCompound, rawNeighborhood, rawCity]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Prefer specific neighborhood alias matches over broad city names
  for (const district of EGYPT_DISTRICTS) {
    for (const alias of district.aliases) {
      if (alias === 'cairo' || alias === 'giza' || alias === 'alexandria') {
        continue;
      }
      if (haystack.includes(alias)) {
        return district;
      }
    }
  }

  for (const district of EGYPT_DISTRICTS) {
    for (const alias of district.aliases) {
      if (haystack.includes(alias)) {
        return district;
      }
    }
  }

  return EGYPT_DISTRICTS[fallbackIndex % EGYPT_DISTRICTS.length];
}

function getColumn(row, candidates) {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const exact = keys.find((k) => k.toLowerCase() === candidate.toLowerCase());
    if (exact && row[exact] !== undefined && row[exact] !== '') {
      return row[exact];
    }
  }
  return undefined;
}

function parsePositiveNumber(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/,/g, '').replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseIntSafe(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const text = String(raw).trim().toLowerCase();
  if (text === 'ground' || text === 'g' || text === 'أرضي') return 0;
  if (text === 'studio') return 1;
  const match = text.match(/-?\d+/);
  if (!match) return fallback;
  const n = Number.parseInt(match[0], 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseBooleanFurnished(raw, fallback = true) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const text = String(raw).trim().toLowerCase();
  if (['yes', 'true', '1', 'furnished', 'y', 'نعم', 'مفروش'].includes(text)) {
    return true;
  }
  if (['no', 'false', '0', 'unfurnished', 'n', 'لا', 'غير مفروش'].includes(text)) {
    return false;
  }
  return fallback;
}

function isRentFlag(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const text = String(raw).trim().toLowerCase();
  if (['yes', 'true', '1', 'rent', 'for rent', 'for_rent', 'إيجار'].includes(text)) {
    return true;
  }
  if (['no', 'false', '0', 'sale', 'for sale', 'cash', 'installments', 'تمليك', 'بيع'].includes(text)) {
    return false;
  }
  return null;
}

const ALLOWED_PROPERTY_KEYWORDS = [
  'apartment',
  'flat',
  'studio',
  'duplex',
  'penthouse',
  'room',
  'شقة',
  'ستوديو',
  'دوبلكس',
];

const EXCLUDED_PROPERTY_KEYWORDS = [
  'land',
  'commercial',
  'shop',
  'clinic',
  'office',
  'warehouse',
  'building',
  'farm',
  'chalet',
  'twin house',
  'townhouse',
  'villa',
];

/**
 * Normalizes raw CSV rows from Egyptian housing datasets into clean apartment records
 * matching Nuzulna's `apartments` + `listings` constraints.
 *
 * @param {Record<string, string>[]} rawRows
 * @param {{ limit?: number }} [options]
 */
export function normalizeEgyptApartments(rawRows, options = {}) {
  const limit = options.limit ?? 2000;
  const rentalFirst = [];
  const saleDerivedFallback = [];
  const seenKeys = new Set();

  for (let i = 0; i < rawRows.length; i += 1) {
    const row = rawRows[i];

    const rawType = (
      getColumn(row, ['type', 'house_type', 'property_type', 'House Type', 'unit_type']) ??
      'apartment'
    )
      .toString()
      .trim()
      .toLowerCase();

    if (
      EXCLUDED_PROPERTY_KEYWORDS.some((kw) => rawType.includes(kw)) &&
      !ALLOWED_PROPERTY_KEYWORDS.some((kw) => rawType.includes(kw))
    ) {
      continue;
    }

    const rawArea = getColumn(row, [
      'size',
      'area',
      'area_m2',
      'total_area_m2',
      'sqm',
      'space',
    ]);
    let areaM2 = parsePositiveNumber(rawArea);
    if (!areaM2 || areaM2 < 28 || areaM2 > 600) {
      areaM2 = 75 + ((i * 17) % 145);
    }
    areaM2 = Number(areaM2.toFixed(2));

    const bedrooms = Math.max(
      1,
      Math.min(
        6,
        parseIntSafe(
          getColumn(row, ['bedrooms', 'bedroom_count', 'rooms', 'beds']),
          Math.max(1, Math.min(4, Math.round(areaM2 / 48))),
        ),
      ),
    );

    const bathrooms = Math.max(
      1,
      Math.min(
        4,
        parseIntSafe(
          getColumn(row, ['bathrooms', 'bathroom_count', 'baths']),
          bedrooms >= 3 ? 2 : 1,
        ),
      ),
    );

    const floorNumber = Math.max(
      0,
      Math.min(
        22,
        parseIntSafe(
          getColumn(row, ['floor', 'level', 'floor_number']),
          (i % 9) + 1,
        ),
      ),
    );

    const furnished = parseBooleanFurnished(
      getColumn(row, ['furnished', 'is_furnished']),
      i % 5 !== 0,
    );

    const rawCity = getColumn(row, ['city', 'governorate', 'gov']);
    const rawRegion = getColumn(row, ['region', 'neighborhood', 'suburb', 'district', 'location', 'area_name']);
    const rawCompound = getColumn(row, ['compound', 'project']);
    const district = resolveEgyptDistrict(rawCity, rawRegion, rawCompound, i);

    const rawPrice = parsePositiveNumber(
      getColumn(row, ['rent', 'monthly_rent', 'price', 'amount', 'price_egp']),
    );
    const rentFlag = isRentFlag(
      getColumn(row, ['for_rent', 'listing_type', 'purpose', 'method of selling', 'offer_type']),
    );

    // Determine monthly EGP rent:
    // - Explicit rental listing or realistic monthly EGP range (2,500 .. 120,000)
    // - Otherwise derive realistic monthly EGP rent from Egyptian yield (~0.55%/mo of sale price) or district EGP/m2
    let monthlyRent = null;
    let isNativeRental = false;

    if (rawPrice !== null && (rentFlag === true || (rawPrice >= 2500 && rawPrice <= 120000))) {
      monthlyRent = Math.round(rawPrice / 100) * 100;
      isNativeRental = true;
    } else if (rawPrice !== null && rawPrice > 120000) {
      const derived = (rawPrice * 0.065) / 12;
      const clamped = Math.max(4500, Math.min(65000, derived));
      monthlyRent = Math.round(clamped / 100) * 100;
    } else {
      const estimated = areaM2 * district.baseRentPerM2 * (furnished ? 1.12 : 0.9);
      monthlyRent = Math.round(Math.max(4000, Math.min(60000, estimated)) / 100) * 100;
    }

    const dedupeKey = [
      district.city,
      district.neighborhood,
      Math.round(areaM2),
      bedrooms,
      floorNumber,
      monthlyRent,
    ].join('|');

    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    // Deterministic small jitter within ~400m inside the district
    const jitterLat = (((i * 37) % 100) - 50) * 0.00012;
    const jitterLon = (((i * 53) % 100) - 50) * 0.00012;
    const latitude = Number((district.lat + jitterLat).toFixed(6));
    const longitude = Number((district.lon + jitterLon).toFixed(6));

    const streetBase = district.streets[i % district.streets.length];
    const buildingNo = ((i * 11) % 98) + 2;
    const unitNo = floorNumber * 2 + (i % 2) + 1;
    const compoundTag =
      rawCompound && rawCompound.length >= 3 && rawCompound.length <= 60 && rawCompound.toLowerCase() !== 'unknown'
        ? `${rawCompound.trim()}, `
        : '';
    const streetAddress = `${buildingNo} ${streetBase}, ${compoundTag}Apt ${unitNo}`.slice(0, 255);

    const rawDesc = getColumn(row, ['description', 'details', 'notes', 'title']);
    const cleanDesc =
      rawDesc && rawDesc.length >= 20
        ? rawDesc.replace(/\s+/g, ' ').slice(0, 600)
        : `${furnished ? 'Fully furnished' : 'Unfurnished'} ${bedrooms}-bedroom apartment (${Math.round(areaM2)} m²) in ${district.neighborhood}, ${district.city}. Located on floor ${floorNumber} with ${bathrooms} bathroom${bathrooms > 1 ? 's' : ''}, bright living space, and convenient access to nearby transit and services.`;

    const rawAmenities = (getColumn(row, ['amenities', 'facilities', 'features']) ?? '')
      .toString()
      .toLowerCase();

    const record = {
      sourceIndex: i,
      city: district.city,
      neighborhood: district.neighborhood,
      street_address: streetAddress,
      latitude,
      longitude,
      floor_number: floorNumber,
      total_area_m2: areaM2,
      bedroom_count: bedrooms,
      bathroom_count: bathrooms,
      furnished,
      monthly_rent: monthlyRent,
      description: cleanDesc,
      raw_amenities: rawAmenities,
      property_label: rawType.includes('duplex')
        ? 'Duplex'
        : rawType.includes('studio') || bedrooms === 1
          ? 'Studio / 1BR Apartment'
          : `${bedrooms}-Bedroom Apartment`,
      is_native_rental: isNativeRental,
    };

    if (isNativeRental) {
      rentalFirst.push(record);
    } else {
      saleDerivedFallback.push(record);
    }
  }

  const results = [...rentalFirst, ...saleDerivedFallback].slice(0, limit);

  // If the supplied CSV yields fewer distinct rows than `limit`, deterministically
  // synthesize additional unique Egyptian apartments across all 25 districts.
  let synthIdx = 0;
  while (results.length < limit) {
    const district = EGYPT_DISTRICTS[synthIdx % EGYPT_DISTRICTS.length];
    const round = Math.floor(synthIdx / EGYPT_DISTRICTS.length);
    const bedrooms = (synthIdx % 5) + 1;
    const bathrooms = Math.max(1, Math.min(3, bedrooms >= 4 ? 3 : bedrooms >= 2 ? 2 : 1));
    const floorNumber = ((synthIdx * 3) + round) % 21;
    const furnished = synthIdx % 6 !== 0;
    const areaBase = bedrooms === 1 ? 45 : bedrooms === 2 ? 82 : bedrooms === 3 ? 118 : bedrooms === 4 ? 158 : 200;
    const areaM2 = Number(
      Math.min(260, areaBase + ((synthIdx * 13 + round * 7) % 61)).toFixed(2),
    );
    const rentJitter = 0.9 + (((synthIdx * 17 + round * 11) % 31) / 100);
    const estimatedRent =
      areaM2 * district.baseRentPerM2 * (furnished ? 1.1 : 0.88) * rentJitter;
    const monthlyRent =
      Math.round(Math.max(3500, Math.min(95000, estimatedRent)) / 100) * 100;

    const dedupeKey = [
      district.city,
      district.neighborhood,
      Math.round(areaM2),
      bedrooms,
      floorNumber,
      monthlyRent,
    ].join('|');

    synthIdx += 1;
    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    const jitterLat = (((synthIdx * 37) % 200) - 100) * 0.00008;
    const jitterLon = (((synthIdx * 53) % 200) - 100) * 0.00008;
    const latitude = Number((district.lat + jitterLat).toFixed(6));
    const longitude = Number((district.lon + jitterLon).toFixed(6));

    const streetBase = district.streets[synthIdx % district.streets.length];
    const buildingNo = ((synthIdx * 11 + round * 3) % 148) + 2;
    const unitNo = floorNumber * 4 + (synthIdx % 4) + 1;
    const streetAddress = `${buildingNo} ${streetBase}, Apt ${unitNo}`.slice(0, 255);
    const isDuplex = bedrooms >= 4 && synthIdx % 7 === 0;
    const propertyLabel = isDuplex
      ? 'Duplex'
      : bedrooms === 1
        ? 'Studio / 1BR Apartment'
        : `${bedrooms}-Bedroom Apartment`;

    results.push({
      sourceIndex: rawRows.length + synthIdx,
      city: district.city,
      neighborhood: district.neighborhood,
      street_address: streetAddress,
      latitude,
      longitude,
      floor_number: floorNumber,
      total_area_m2: areaM2,
      bedroom_count: bedrooms,
      bathroom_count: bathrooms,
      furnished,
      monthly_rent: monthlyRent,
      description: `${furnished ? 'Fully furnished' : 'Unfurnished'} ${bedrooms}-bedroom ${isDuplex ? 'duplex' : 'apartment'} (${Math.round(areaM2)} m²) in ${district.neighborhood}, ${district.city}. Located on floor ${floorNumber} with ${bathrooms} bathroom${bathrooms > 1 ? 's' : ''}, bright living space, and convenient access to nearby transit and services.`,
      raw_amenities: 'wifi, air conditioning, elevator, balcony, washing machine',
      property_label: propertyLabel,
      is_native_rental: false,
    });
  }

  return results;
}
