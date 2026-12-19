import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { StyleCatalogStore } from '../packages/studio/src/catalog.js';
import { getReactBitsVariant } from '../packages/studio/src/reactbits-variants.js';

const catalog = new StyleCatalogStore(fileURLToPath(new URL('../style-library/', import.meta.url)));
const browse = {source:'reactbits', galleryView:true};
afterAll(() => catalog.reload());

describe('Studio gallery: published React Bits families', () => {
  it('does not infer identity from a display title or an unverified source', () => {
    const item = catalog.getComponentRecord('reactbits/callchip-js-css')!;
    expect(getReactBitsVariant({...item, sourceId:'other'})).toBeNull();
    expect(getReactBitsVariant({...item, sourceUrl:'https://example.org/r/CallChip-JS-CSS.json'})).toBeNull();
    expect(getReactBitsVariant({...item, name:'CallChip', slug:'callchip'})).toBeNull();
    expect(getReactBitsVariant(item)?.family).toBe('CallChip');
  });
  it('groups before pagination and uses the preferred eligible implementation', () => {
    const filters = {...browse, category:'ai-agent', kind:'component', framework:'react'};
    const first = catalog.searchComponents({...filters,limit:1});
    const second = catalog.searchComponents({...filters,limit:1,offset:1});
    const all = catalog.searchComponents({...filters,limit:120});
    expect(all.total).toBeGreaterThan(1);
    expect(first.total).toBe(all.total);
    expect(second.total).toBe(all.total);
    expect(all.items.slice(0,2)).toEqual([...first.items,...second.items]);
    expect(new Set(all.items.map(item => getReactBitsVariant(item)?.family)).size).toBe(all.total);
    expect(catalog.searchComponents({...filters,offset:all.total})).toEqual({total:all.total,items:[]});
    expect(catalog.searchComponents({...browse,q:'CallChip'})).toMatchObject({total:1,items:[{id:'reactbits/callchip-ts-tw',variantCount:4}]});
    expect(catalog.searchComponents({...browse,q:'CallChip-JS-CSS'})).toMatchObject({total:1,items:[{id:'reactbits/callchip-js-css',variantCount:4}]});
    expect(catalog.searchComponents({...browse,q:'CallChip',framework:'vue'}).total).toBe(0);
  });
  it('keeps every original source record, in registry preference order', () => {
    const versions = catalog.getGalleryVersions('reactbits/callchip-js-css');
    const ids = versions.map(v => v.id);
    expect(ids).toEqual(['ts-tw','ts-css','js-tw','js-css'].map(s => 'reactbits/callchip-'+s));
    const raw = catalog.searchComponents({source:'reactbits',q:'CallChip'});
    expect(raw.total).toBe(4);
    expect(raw.items.map(v => v.id).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const detail = catalog.getComponentDetail(id,false)!;
      expect(detail.id).toBe(id);
      expect(detail.sourceFiles.some(f => /\.css$/.test(f.fileName))).toBe(id.endsWith('css'));
      expect(detail.sourceFiles.some(f => f.fileName === (id.includes('-ts-') ? 'CallChip.tsx' : 'CallChip.jsx'))).toBe(true);
    }
  });
  it('offers verified sound pairs as source only and keeps grouped sidebar totals accurate', () => {
    expect(catalog.searchComponents({...browse,q:'SoundZap'})).toMatchObject({total:1,items:[{id:'reactbits/soundzap-ts',variantCount:2,sourceOnly:true}]});
    expect(catalog.getGalleryVersions('reactbits/soundzap-ts').map(v => v.label)).toEqual(['TS','JS']);
    expect(catalog.searchComponents({...browse,q:'SoundZap',webOnly:true}).total).toBe(0);
    const facets = catalog.getGalleryFacets();
    expect(facets.sources.reactbits).toBe(catalog.searchComponents({...browse,limit:1}).total);
    expect(facets.total).toBe(catalog.searchComponents({galleryView:true,limit:1}).total);
  });
});
