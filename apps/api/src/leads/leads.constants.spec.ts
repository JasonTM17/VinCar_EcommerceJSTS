import { canonicalLeadPhoneKey } from './leads.constants';

describe('canonicalLeadPhoneKey', () => {
  it('collapses +84 and leading-0 Vietnamese forms to the same 84... key', () => {
    expect(canonicalLeadPhoneKey('+84 912 345 678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('0912 345 678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('0912345678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('+84912345678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('84912345678')).toBe('84912345678');

    expect(canonicalLeadPhoneKey('0901234567')).toBe('84901234567');
    expect(canonicalLeadPhoneKey('+84 901 234 567')).toBe('84901234567');
  });

  it('strips punctuation, spaces and parentheses before building the key', () => {
    expect(canonicalLeadPhoneKey('(0912) 345-678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('0912.345.678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('+84-912-345-678')).toBe('84912345678');
    expect(canonicalLeadPhoneKey('+84 912 345 678')).toBe('84912345678');
  });

  it('keeps other country codes as digits without converting them', () => {
    expect(canonicalLeadPhoneKey('+1 (415) 555-2671')).toBe('14155552671');
    expect(canonicalLeadPhoneKey('+44 20 7946 0958')).toBe('442079460958');
    expect(canonicalLeadPhoneKey('+84 28 3822 1234')).toBe('842838221234');
  });

  it('returns only digits for a punctuation-free input', () => {
    expect(canonicalLeadPhoneKey('')).toBe('');
    expect(canonicalLeadPhoneKey('0')).toBe('84');
  });
});
