import { describe, expect, it } from 'vitest';
import { createGazetteer, tidyName } from '../src/ui/places.ts';

const STOPS: [name: string, lat: number, lon: number][] = [
  ['Thiyagarayanagar Terminus', 13.035, 80.23],
  ['Panagal Park', 13.037, 80.231],
  ['Anna Nagar', 12.868, 80.064],
  ['Anna Nagar Roundtana', 13.085, 80.22],
  ['Anna Nagar West Depot', 13.094, 80.198],
  ['Nagara Thottam', 13.2, 80.3],
  ['Water Tank', 13.2, 80.1],
  ['Water Tank', 13.2005, 80.1],
  ['Water Tank', 12.8, 80.1],
];
const gazetteer = createGazetteer({
  names: STOPS.map(([name]) => name),
  lat: Float64Array.from(STOPS, ([, lat]) => lat),
  lon: Float64Array.from(STOPS, ([, , lon]) => lon),
});
const names = (query: string) => gazetteer.search(query).map((place) => place.name);

describe('search', () => {
  it('puts the well known area before a village of the same name', () => {
    const [first] = gazetteer.search('anna nagar');
    expect(first.name).toBe('Anna Nagar');
    expect(first.lat).toBeCloseTo(13.085);
  });
  it('ignores case, spaces and dots, and knows other names', () => {
    expect(names('t nagar')[0]).toBe('T. Nagar');
    expect(names('Pondy')[0]).toBe('T. Nagar');
  });
  it('puts well known areas before stops that only start the same way', () => {
    expect(names('nagar').slice(0, 2)).toEqual(['T. Nagar', 'Anna Nagar']);
    expect(names('nagar')).toContain('Nagara Thottam');
    expect(names('nagara')).toEqual(['Nagara Thottam']);
  });
  it('matches from the start of any word', () => {
    expect(names('west depot')).toEqual(['Anna Nagar West Depot']);
  });
  it('joins the two sides of a road but not places far apart', () => {
    expect(gazetteer.search('water tank').map((place) => place.stops)).toEqual([[6, 7], [8]]);
  });
  it('tells places with the same name apart', () => {
    const found = gazetteer.search('anna nagar').filter((place) => place.name === 'Anna Nagar');
    expect(found.map((place) => place.hint)).toEqual([undefined, 'near T. Nagar']);
  });
  it('forgives a slip in the spelling, but only when nothing matches as typed', () => {
    expect(names('panagel park')).toEqual(['Panagal Park']);
    expect(names('anna nager west')).toEqual(['Anna Nagar West Depot']);
    expect(names('west')).toEqual(['Anna Nagar West Depot']);
    expect(names('panx')).toEqual([]);
  });
  it('finds nothing for nonsense', () => expect(names('zzzz')).toEqual([]));
});

describe('places', () => {
  it('counts every stop around a landmark', () => {
    expect(gazetteer.search('t nagar')[0].stops).toEqual([0, 1]);
  });
  it('leaves out landmarks next to the pin', () => {
    const listed = gazetteer.suggested({ lat: 13.035, lon: 80.23 }).map((place) => place.name);
    expect(listed).toEqual(['Anna Nagar']);
  });
  it('names a spot after the landmark, then the nearest stop, then nothing', () => {
    expect(gazetteer.describe({ lat: 13.036, lon: 80.23 })).toBe('T. Nagar');
    expect(gazetteer.describe({ lat: 13.2, lon: 80.102 })).toBe('Near Water Tank');
    expect(gazetteer.describe({ lat: 13.05, lon: 80.45 })).toBe('Pin on the map');
  });
});

it.each([
  ['M.G.R.Koyambedu', 'M.G.R. Koyambedu'],
  ['MGR CHENNAI CENTRAL', 'MGR Chennai Central'],
  ['Avadi B.T', 'Avadi Bus Terminus'],
  ['Royapuram terminus', 'Royapuram Terminus'],
  ['<script>alert(1)</script>', '<script>alert(1)</script>'],
])('tidies %s', (raw, tidy) => expect(tidyName(raw)).toBe(tidy));
