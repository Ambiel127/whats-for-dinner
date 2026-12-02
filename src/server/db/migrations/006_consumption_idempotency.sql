-- 一次确认意图的 UUID；旧事件和撤销事件保持 NULL，不改写历史。
ALTER TABLE consumption_events ADD COLUMN idempotency_key TEXT;
-- 原始请求的 canonical SHA256；不随库存或事件撤销状态变化。
ALTER TABLE consumption_events ADD COLUMN request_hash TEXT;

CREATE UNIQUE INDEX idx_consumption_events_idempotency_key
  ON consumption_events(idempotency_key);
