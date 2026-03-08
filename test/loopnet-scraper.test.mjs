import { describe, it, expect } from 'vitest';
import {
  parsePrice,
  parseSqft,
  parseCapRate,
  parseAcres,
  parseCityStateZip,
  extractListingId,
  isCommercialType,
  detectPropertyType,
  parseListingCard,
} from '../src/scrapers/loopnet-parser.mjs';
import { buildSearchUrl, toCSV } from '../src/scrapers/loopnet.mjs';

describe('loopnet-parser', () => {
  describe('parsePrice', () => {
    it('parses $3,000,000', () => {
      expect(parsePrice('$3,000,000')).toBe(3000000);
    });
    it('parses $1.2M', () => {
      expect(parsePrice('$1.2M')).toBe(1200000);
    });
    it('parses $500K', () => {
      expect(parsePrice('$500K')).toBe(500000);
    });
    it('parses $750,000', () => {
      expect(parsePrice('$750,000')).toBe(750000);
    });
    it('returns null for empty', () => {
      expect(parsePrice('')).toBeNull();
    });
    it('returns null for garbage', () => {
      expect(parsePrice('N/A')).toBeNull();
    });
  });

  describe('parseSqft', () => {
    it('parses "69,600 SF"', () => {
      expect(parseSqft('69,600 SF')).toBe(69600);
    });
    it('parses "1,200 sq ft"', () => {
      expect(parseSqft('1,200 sq ft')).toBe(1200);
    });
    it('parses "500 SF"', () => {
      expect(parseSqft('500 SF')).toBe(500);
    });
    it('returns null for non-sqft', () => {
      expect(parseSqft('$500')).toBeNull();
    });
  });

  describe('parseCapRate', () => {
    it('parses "6.5% Cap Rate"', () => {
      expect(parseCapRate('6.5% Cap Rate')).toBe(6.5);
    });
    it('parses "10%"', () => {
      expect(parseCapRate('10%')).toBe(10);
    });
    it('returns null for no percent', () => {
      expect(parseCapRate('no cap rate')).toBeNull();
    });
  });

  describe('parseAcres', () => {
    it('parses "1.60 AC"', () => {
      expect(parseAcres('1.60 AC')).toBe(1.6);
    });
    it('parses "0.5 Acres"', () => {
      expect(parseAcres('0.5 Acres')).toBe(0.5);
    });
    it('parses "10 AC"', () => {
      expect(parseAcres('10 AC')).toBe(10);
    });
    it('returns null for non-acreage', () => {
      expect(parseAcres('500 SF')).toBeNull();
    });
  });

  describe('parseCityStateZip', () => {
    it('parses "San Diego, CA 92101"', () => {
      const result = parseCityStateZip('San Diego, CA 92101');
      expect(result).toEqual({ city: 'San Diego', state: 'CA', zip: '92101' });
    });
    it('parses "Fort Myers Beach, FL 33931"', () => {
      const result = parseCityStateZip('Fort Myers Beach, FL 33931');
      expect(result).toEqual({ city: 'Fort Myers Beach', state: 'FL', zip: '33931' });
    });
    it('parses "Miami, FL" without zip', () => {
      const result = parseCityStateZip('Miami, FL');
      expect(result).toEqual({ city: 'Miami', state: 'FL', zip: null });
    });
    it('handles empty string', () => {
      const result = parseCityStateZip('');
      expect(result).toEqual({ city: null, state: null, zip: null });
    });
  });

  describe('extractListingId', () => {
    it('extracts from full URL', () => {
      expect(extractListingId('https://www.loopnet.com/Listing/2945-Estero-Blvd-Fort-Myers-Beach-FL/35443684/')).toBe('35443684');
    });
    it('extracts from relative URL', () => {
      expect(extractListingId('/Listing/123-Main-St/12345/')).toBe('12345');
    });
    it('returns null for non-listing URL', () => {
      expect(extractListingId('/search/commercial/')).toBeNull();
    });
  });

  describe('isCommercialType', () => {
    it('accepts Office', () => {
      expect(isCommercialType('Office')).toBe(true);
    });
    it('accepts Retail', () => {
      expect(isCommercialType('Retail')).toBe(true);
    });
    it('rejects Land', () => {
      expect(isCommercialType('Land')).toBe(false);
    });
    it('rejects Residential', () => {
      expect(isCommercialType('Residential')).toBe(false);
    });
    it('rejects Condo', () => {
      expect(isCommercialType('Condo')).toBe(false);
    });
    it('accepts null (unknown)', () => {
      expect(isCommercialType(null)).toBe(true);
    });
  });

  describe('detectPropertyType', () => {
    it('detects Office', () => {
      expect(detectPropertyType('Class A Office Space')).toBe('Office');
    });
    it('detects Retail', () => {
      expect(detectPropertyType('Retail Strip Center')).toBe('Retail');
    });
    it('detects Industrial', () => {
      expect(detectPropertyType('Industrial Warehouse')).toBe('Industrial');
    });
    it('detects Mixed-Use', () => {
      expect(detectPropertyType('Mixed-Use Building')).toBe('Mixed-Use');
    });
    it('returns null for unknown', () => {
      expect(detectPropertyType('Something random')).toBeNull();
    });
  });

  describe('parseListingCard', () => {
    it('parses a complete listing card', () => {
      const result = parseListingCard({
        url: 'https://www.loopnet.com/Listing/2945-Estero-Blvd-Fort-Myers-Beach-FL/35443684/',
        imageUrl: 'https://images1.loopnet.com/test.jpg',
        propertyType: 'Retail',
        texts: [
          '2945 Estero Blvd',
          'Fort Myers Beach, FL 33931',
          '$3,000,000',
          '69,600 SF',
          '6.5% Cap Rate',
          '1.60 AC',
          'Tourist hub with 1.8M+ annual visitors and great visibility',
        ],
      });

      expect(result).not.toBeNull();
      expect(result.listingId).toBe('35443684');
      expect(result.address).toBe('2945 Estero Blvd');
      expect(result.city).toBe('Fort Myers Beach');
      expect(result.state).toBe('FL');
      expect(result.zip).toBe('33931');
      expect(result.price).toBe(3000000);
      expect(result.priceDisplay).toBe('$3,000,000');
      expect(result.sqft).toBe(69600);
      expect(result.propertyType).toBe('Retail');
      expect(result.capRate).toBe(6.5);
      expect(result.acres).toBe(1.6);
      expect(result.imageUrl).toBe('https://images1.loopnet.com/test.jpg');
    });

    it('returns null for non-listing URL', () => {
      const result = parseListingCard({
        url: '/search/',
        imageUrl: null,
        propertyType: null,
        texts: [],
      });
      expect(result).toBeNull();
    });

    it('handles partial data gracefully', () => {
      const result = parseListingCard({
        url: '/Listing/123-Main-St/99999/',
        imageUrl: null,
        propertyType: null,
        texts: ['$750,000'],
      });

      expect(result).not.toBeNull();
      expect(result.listingId).toBe('99999');
      expect(result.price).toBe(750000);
      expect(result.address).toBeNull();
      expect(result.city).toBeNull();
    });

    it('converts relative URLs to absolute', () => {
      const result = parseListingCard({
        url: '/Listing/Test/12345/',
        imageUrl: null,
        propertyType: null,
        texts: [],
      });
      expect(result.url).toBe('https://www.loopnet.com/Listing/Test/12345/');
    });
  });
});

describe('loopnet scraper', () => {
  describe('buildSearchUrl', () => {
    it('builds FL search URL', () => {
      expect(buildSearchUrl('FL')).toBe(
        'https://www.loopnet.com/search/commercial-real-estate/FL/for-sale/'
      );
    });
    it('uppercases state code', () => {
      expect(buildSearchUrl('ca')).toBe(
        'https://www.loopnet.com/search/commercial-real-estate/CA/for-sale/'
      );
    });
  });

  describe('toCSV', () => {
    it('generates CSV with headers', () => {
      const csv = toCSV([
        {
          listingId: '123',
          url: 'https://example.com',
          address: '100 Main St',
          city: 'Miami',
          state: 'FL',
          zip: '33101',
          price: 500000,
          priceDisplay: '$500,000',
          sqft: 2000,
          propertyType: 'Office',
          capRate: 7.5,
          acres: null,
          description: 'Nice office',
          imageUrl: null,
          scrapedAt: '2026-01-01T00:00:00Z',
        },
      ]);

      const lines = csv.split('\n');
      expect(lines[0]).toBe('listingId,url,address,city,state,zip,price,sqft,propertyType,capRate,acres,description');
      expect(lines[1]).toContain('123');
      expect(lines[1]).toContain('Miami');
    });

    it('escapes commas in fields', () => {
      const csv = toCSV([
        {
          listingId: '456',
          url: 'https://example.com',
          address: '100 Main St, Suite 200',
          city: 'Miami',
          state: 'FL',
          zip: '33101',
          price: 1000000,
          priceDisplay: '$1,000,000',
          sqft: null,
          propertyType: 'Retail',
          capRate: null,
          acres: null,
          description: 'Has a comma, here',
          imageUrl: null,
          scrapedAt: '2026-01-01T00:00:00Z',
        },
      ]);

      expect(csv).toContain('"100 Main St, Suite 200"');
      expect(csv).toContain('"Has a comma, here"');
    });
  });
});
