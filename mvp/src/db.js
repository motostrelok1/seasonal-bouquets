import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const VERSION = 'demo-1';

export function createDemoDb() {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../migrations/001_catalog.sql', import.meta.url), 'utf8'));
    db.exec('PRAGMA query_only = ON');
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

export function getCatalog(db) {
  const version = db.prepare('SELECT id, currency, demo FROM price_versions WHERE id = ?').get(VERSION);
  if (!version || version.demo !== 1) throw new Error('Demo catalog unavailable');
  const formats = db.prepare(`SELECT code, name,
      target_height_min_cm AS heightMinCm, target_height_max_cm AS heightMaxCm,
      target_width_min_cm AS widthMinCm, target_width_max_cm AS widthMaxCm,
      subscription_kopecks AS subscriptionKopecks, trial_kopecks AS trialKopecks,
      rent_kopecks AS rentKopecks, buy_kopecks AS buyKopecks, deposit_kopecks AS depositKopecks
      FROM format_prices WHERE version_id = ?
      ORDER BY CASE code WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 END`).all(VERSION);
  const deliveryZones = db.prepare(`SELECT code, label, price_kopecks AS priceKopecks
      FROM delivery_zones WHERE version_id = ?
      ORDER BY CASE code WHEN 'inside_mkad' THEN 1 WHEN 'outside_0_20' THEN 2 WHEN 'outside_20_50' THEN 3 ELSE 4 END`).all(VERSION);
  const certificateNominalsKopecks = db.prepare('SELECT nominal_kopecks FROM gift_denominations WHERE version_id = ? ORDER BY nominal_kopecks').all(VERSION).map(x=>x.nominal_kopecks);
  if (formats.length !== 3 || deliveryZones.length !== 4 || certificateNominalsKopecks.length !== 3) throw new Error('Incomplete demo catalog');
  return {
    demo:true, priceVersion:version.id, currency:version.currency,
    formats, deliveryZones, certificateNominalsKopecks,
    periodDays:[7,14,30], vaseOptions:['own','rent','buy'],
    quantityRange:{min:1,max:20}, trialRentalDays:14
  };
}
