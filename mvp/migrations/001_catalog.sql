PRAGMA foreign_keys = ON;
BEGIN;
CREATE TABLE price_versions (
  id TEXT PRIMARY KEY,
  currency TEXT NOT NULL CHECK(currency = 'RUB'),
  demo INTEGER NOT NULL CHECK(demo = 1)
) STRICT;
CREATE TABLE format_prices (
  version_id TEXT NOT NULL REFERENCES price_versions(id),
  code TEXT NOT NULL CHECK(code IN ('S','M','L')),
  name TEXT NOT NULL,
  target_height_min_cm INTEGER NOT NULL CHECK(target_height_min_cm > 0),
  target_height_max_cm INTEGER NOT NULL CHECK(target_height_max_cm >= target_height_min_cm),
  target_width_min_cm INTEGER NOT NULL CHECK(target_width_min_cm > 0),
  target_width_max_cm INTEGER NOT NULL CHECK(target_width_max_cm >= target_width_min_cm),
  subscription_kopecks INTEGER NOT NULL CHECK(subscription_kopecks > 0),
  trial_kopecks INTEGER NOT NULL CHECK(trial_kopecks > 0),
  rent_kopecks INTEGER NOT NULL CHECK(rent_kopecks >= 0),
  buy_kopecks INTEGER NOT NULL CHECK(buy_kopecks >= 0),
  deposit_kopecks INTEGER NOT NULL CHECK(deposit_kopecks >= 0),
  PRIMARY KEY(version_id, code)
) STRICT;
CREATE TABLE delivery_zones (
  version_id TEXT NOT NULL REFERENCES price_versions(id),
  code TEXT NOT NULL CHECK(code IN ('inside_mkad','outside_0_20','outside_20_50','individual')),
  label TEXT NOT NULL,
  price_kopecks INTEGER,
  CHECK((code = 'individual' AND price_kopecks IS NULL) OR
        (code != 'individual' AND price_kopecks IS NOT NULL AND price_kopecks >= 0)),
  PRIMARY KEY(version_id, code)
) STRICT;
CREATE TABLE gift_denominations (
  version_id TEXT NOT NULL REFERENCES price_versions(id),
  nominal_kopecks INTEGER NOT NULL CHECK(nominal_kopecks > 0),
  PRIMARY KEY(version_id, nominal_kopecks)
) STRICT;
INSERT INTO price_versions VALUES ('demo-1','RUB',1);
INSERT INTO format_prices VALUES
 ('demo-1','S','Камерный',25,35,20,30,290000,350000,30000,150000,150000),
 ('demo-1','M','Интерьерный',45,60,35,50,490000,550000,50000,250000,250000),
 ('demo-1','L','Премиум',70,100,45,70,790000,890000,70000,450000,450000);
INSERT INTO delivery_zones VALUES
 ('demo-1','inside_mkad','Москва, внутри МКАД',70000),
 ('demo-1','outside_0_20','До 20 км за МКАД',120000),
 ('demo-1','outside_20_50','Более 20–50 км за МКАД',180000),
 ('demo-1','individual','Более 50 км, Московская область',NULL);
INSERT INTO gift_denominations VALUES ('demo-1',300000),('demo-1',500000),('demo-1',1000000);
PRAGMA user_version=1;
COMMIT;
