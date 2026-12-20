-- Stage 4.2, synthetic orders only. No contacts, real addresses or payment records.
BEGIN IMMEDIATE;
CREATE TABLE test_locations (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  segment TEXT NOT NULL CHECK(segment IN ('cafe','salon','boutique','clinic')),
  delivery_zone TEXT NOT NULL CHECK(delivery_zone IN ('inside_mkad','outside_0_20','outside_20_50','individual')),
  requires_review INTEGER NOT NULL CHECK(requires_review IN (0,1))
) STRICT;
INSERT INTO test_locations VALUES
 ('demo_cafe','Тестовая кофейня','cafe','inside_mkad',0),
 ('demo_salon','Тестовый салон','salon','outside_0_20',0),
 ('demo_boutique','Тестовый бутик','boutique','outside_20_50',0),
 ('demo_clinic','Тестовая клиника','clinic','inside_mkad',1),
 ('demo_remote','Тестовая удалённая точка','boutique','individual',0);
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  idempotency_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_hash)=64),
  request_hash TEXT NOT NULL CHECK(length(request_hash)=64),
  access_hash TEXT NOT NULL UNIQUE CHECK(length(access_hash)=64),
  kind TEXT NOT NULL CHECK(kind IN ('subscription','trial','certificate')),
  location_code TEXT REFERENCES test_locations(code),
  price_version TEXT NOT NULL REFERENCES price_versions(id),
  currency TEXT NOT NULL CHECK(currency='RUB'),
  state TEXT NOT NULL CHECK(state IN ('awaiting_confirmation','awaiting_payment','cancelled')),
  pricing_complete INTEGER NOT NULL CHECK(pricing_complete IN (0,1)),
  subtotal_kopecks INTEGER NOT NULL CHECK(subtotal_kopecks>=0),
  total_kopecks INTEGER CHECK(total_kopecks>=0),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK((kind='certificate' AND location_code IS NULL) OR (kind!='certificate' AND location_code IS NOT NULL)),
  CHECK((pricing_complete=1 AND total_kopecks=subtotal_kopecks AND total_kopecks IS NOT NULL) OR
        (pricing_complete=0 AND total_kopecks IS NULL)),
  CHECK(state!='awaiting_payment' OR pricing_complete=1)
) STRICT;
CREATE TABLE order_items (
  order_id TEXT NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL CHECK(position>=0),
  code TEXT NOT NULL CHECK(code IN ('composition','delivery','vase_rent','refundable_deposit','vase_purchase','certificate')),
  quantity INTEGER NOT NULL CHECK(quantity>=1),
  unit_kopecks INTEGER CHECK(unit_kopecks>=0),
  amount_kopecks INTEGER CHECK(amount_kopecks>=0),
  refundable INTEGER NOT NULL CHECK(refundable IN (0,1)),
  PRIMARY KEY(order_id,position),
  CHECK((unit_kopecks IS NULL AND amount_kopecks IS NULL AND code='delivery') OR
        (unit_kopecks IS NOT NULL AND amount_kopecks IS NOT NULL AND amount_kopecks=quantity*unit_kopecks)),
  CHECK((code='refundable_deposit' AND refundable=1) OR (code!='refundable_deposit' AND refundable=0))
) STRICT;
CREATE TABLE order_events (
  seq INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  event TEXT NOT NULL CHECK(event IN ('created','test_confirmed','cancelled')),
  from_state TEXT CHECK(from_state IN ('awaiting_confirmation','awaiting_payment')),
  to_state TEXT NOT NULL CHECK(to_state IN ('awaiting_confirmation','awaiting_payment','cancelled')),
  created_at TEXT NOT NULL,
  CHECK((event='created' AND from_state IS NULL AND to_state='awaiting_confirmation') OR
        (event='test_confirmed' AND from_state='awaiting_confirmation' AND to_state='awaiting_payment') OR
        (event='cancelled' AND from_state IS NOT NULL AND to_state='cancelled'))
) STRICT;
CREATE INDEX order_events_order ON order_events(order_id,seq);
CREATE TRIGGER orders_no_snapshot_change
BEFORE UPDATE OF id,idempotency_hash,request_hash,access_hash,kind,location_code,price_version,currency,pricing_complete,subtotal_kopecks,total_kopecks,snapshot_json,created_at ON orders
BEGIN SELECT RAISE(ABORT,'order price snapshot is immutable'); END;
CREATE TRIGGER orders_valid_transition BEFORE UPDATE OF state ON orders
WHEN NOT ((OLD.state='awaiting_confirmation' AND NEW.state IN ('awaiting_payment','cancelled')) OR
          (OLD.state='awaiting_payment' AND NEW.state='cancelled'))
BEGIN SELECT RAISE(ABORT,'invalid order transition'); END;
CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders
BEGIN SELECT RAISE(ABORT,'order history is immutable'); END;
CREATE TRIGGER item_no_update BEFORE UPDATE ON order_items
BEGIN SELECT RAISE(ABORT,'order items are immutable'); END;
CREATE TRIGGER item_no_delete BEFORE DELETE ON order_items
BEGIN SELECT RAISE(ABORT,'order items are immutable'); END;
CREATE TRIGGER item_no_late_insert BEFORE INSERT ON order_items
WHEN EXISTS(SELECT 1 FROM order_events WHERE order_id=NEW.order_id)
BEGIN SELECT RAISE(ABORT,'order snapshot complete'); END;
CREATE TRIGGER event_no_update BEFORE UPDATE ON order_events
BEGIN SELECT RAISE(ABORT,'order events are immutable'); END;
CREATE TRIGGER event_no_delete BEFORE DELETE ON order_events
BEGIN SELECT RAISE(ABORT,'order events are immutable'); END;
CREATE TRIGGER event_no_duplicate_create BEFORE INSERT ON order_events
WHEN NEW.event='created' AND EXISTS(SELECT 1 FROM order_events WHERE order_id=NEW.order_id)
BEGIN SELECT RAISE(ABORT,'order already created'); END;
CREATE TRIGGER test_locations_no_update BEFORE UPDATE ON test_locations
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER test_locations_no_delete BEFORE DELETE ON test_locations
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER price_versions_no_update BEFORE UPDATE ON price_versions
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER price_versions_no_delete BEFORE DELETE ON price_versions
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER format_prices_no_update BEFORE UPDATE ON format_prices
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER format_prices_no_delete BEFORE DELETE ON format_prices
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER delivery_zones_no_update BEFORE UPDATE ON delivery_zones
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER delivery_zones_no_delete BEFORE DELETE ON delivery_zones
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER gift_denominations_no_update BEFORE UPDATE ON gift_denominations
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
CREATE TRIGGER gift_denominations_no_delete BEFORE DELETE ON gift_denominations
BEGIN SELECT RAISE(ABORT,'demo catalog and locations are immutable'); END;
PRAGMA application_id=1396854093;
PRAGMA user_version=2;
COMMIT;
