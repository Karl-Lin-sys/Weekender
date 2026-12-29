import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSystemInstruction,
  DEFAULT_PREFERENCES,
  extractPlacesFromInteraction,
  formatDistance,
  formatDuration,
  formatPriceLevel,
  inferPlaceCategory,
  isQuotaError,
  parseMarkdownBlocks,
  reorderPlanItems,
  sanitizeHttpsUrl,
} from './concierge';
import type { SavedPlanItem } from '../types/concierge';

test('extractPlacesFromInteraction deduplicates google_maps_result and annotations', () => {
  const interaction = {
    steps: [
      {
        type: 'google_maps_result',
        result: [
          {
            places: [
              {
                name: 'Dolores Park',
                url: 'https://maps.google.com/?cid=123',
                review_snippets: [{ text: 'Great skyline view on sunny weekends.' }],
              },
              {
                name: 'Tartine Bakery',
                url: 'https://maps.google.com/?cid=456',
                review_snippets: ['Famous morning buns.'],
              },
            ],
          },
        ],
      },
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'Check out Dolores Park and Tartine Bakery.',
            annotations: [
              {
                type: 'place_citation',
                name: 'Dolores Park',
                url: 'https://maps.google.com/?cid=123',
              },
              {
                type: 'url_citation',
                title: 'Unsafe Link',
                url: 'javascript:alert(1)',
              },
              {
                type: 'place_citation',
                name: 'Mission Bowling Club',
                url: 'https://maps.google.com/?cid=789',
              },
            ],
          },
        ],
      },
    ],
  };

  const places = extractPlacesFromInteraction(interaction, 'all');
  assert.equal(places.length, 3);
  assert.equal(places[0].name, 'Dolores Park');
  assert.equal(places[0].category, 'park');
  assert.equal(places[0].reviewSnippets[0].text, 'Great skyline view on sunny weekends.');
  assert.equal(places[1].name, 'Tartine Bakery');
  assert.equal(places[1].category, 'restaurant');
  assert.equal(places[2].name, 'Mission Bowling Club');
  assert.equal(places[2].category, 'activity');
});

test('inferPlaceCategory respects types and keywords', () => {
  assert.equal(inferPlaceCategory('Central Meadow', ['park']), 'park');
  assert.equal(inferPlaceCategory('Corner Taqueria', null), 'restaurant');
  assert.equal(inferPlaceCategory('City Art Museum', ['museum']), 'activity');
});

test('sanitizeHttpsUrl allows http/https and rejects javascript/data', () => {
  assert.equal(sanitizeHttpsUrl('https://maps.google.com/test'), 'https://maps.google.com/test');
  assert.equal(sanitizeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpsUrl('data:text/html,hi'), null);
  assert.equal(sanitizeHttpsUrl(''), null);
});

test('buildSystemInstruction includes neighborhood, group size, and budget', () => {
  const prompt = buildSystemInstruction({
    ...DEFAULT_PREFERENCES,
    neighborhood: 'Williamsburg, Brooklyn, NY',
    groupSize: '5+',
    budget: 'free',
    category: 'park',
  });
  assert.match(prompt, /Williamsburg, Brooklyn, NY/);
  assert.match(prompt, /5\+ group/);
  assert.match(prompt, /Free/);
  assert.match(prompt, /parks, gardens/i);
});

test('formatDistance and formatDuration format cleanly', () => {
  assert.equal(formatDistance(150), '150 m');
  assert.equal(formatDistance(1609.344 * 2.34), '2.3 mi');
  assert.equal(formatDuration(15 * 60000), '15 min');
  assert.equal(formatDuration(95 * 60000), '1h 35m');
  assert.equal(formatDuration(120 * 60000), '2h');
});

test('formatPriceLevel maps SDK and REST formats', () => {
  assert.equal(formatPriceLevel('PRICE_LEVEL_INEXPENSIVE'), '$');
  assert.equal(formatPriceLevel('PRICE_LEVEL_MODERATE'), '$$');
  assert.equal(formatPriceLevel('FREE'), 'Free');
  assert.equal(formatPriceLevel(undefined), null);
});

test('reorderPlanItems moves items safely without mutating source', () => {
  const make = (id: string): SavedPlanItem => ({
    id,
    day: 'Saturday',
    note: '',
    place: {
      id,
      name: id,
      url: 'https://maps.google.com',
      category: 'park',
      reviewSnippets: [],
      source: 'grounding',
    },
  });
  const items = [make('a'), make('b'), make('c')];
  const moved = reorderPlanItems(items, 0, 2);
  assert.deepEqual(
    moved.map((i) => i.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    items.map((i) => i.id),
    ['a', 'b', 'c']
  );
  assert.equal(reorderPlanItems(items, -1, 1), items);
});

test('parseMarkdownBlocks parses headings, bold, links, and lists', () => {
  const md = `## Afternoon Plan\n\nStart at **Sample Park** or visit [Map Link](https://maps.google.com).\n\n- Stop one\n- Stop two`;
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  if (blocks[1].type === 'paragraph') {
    assert.ok(blocks[1].inlines.some((n) => n.type === 'bold' && n.text === 'Sample Park'));
    assert.ok(blocks[1].inlines.some((n) => n.type === 'link' && n.url === 'https://maps.google.com/'));
  }
  assert.equal(blocks[2].type, 'list');
  if (blocks[2].type === 'list') {
    assert.equal(blocks[2].items.length, 2);
  }
});

test('isQuotaError detects common Google Maps quota errors', () => {
  assert.equal(isQuotaError(new Error('RESOURCE_EXHAUSTED: quota exceeded')), true);
  assert.equal(isQuotaError(new Error('OVER_QUERY_LIMIT')), true);
  assert.equal(isQuotaError(new Error('OverQuotaMapError')), true);
  assert.equal(isQuotaError(new Error('Network offline')), false);
});
