CREATE TABLE IF NOT EXISTS telegram_subscriptions (
    bot_id bigint NOT NULL,
    chat_id bigint NOT NULL,
    thread_id bigint,
    PRIMARY KEY (bot_id, chat_id)
);

CREATE TABLE IF NOT EXISTS telegram_report_deliveries (
    bot_id bigint NOT NULL,
    slot text NOT NULL,
    chat_id bigint NOT NULL,
    claim_token uuid NOT NULL,
    lease_until timestamptz NOT NULL,
    sent_at timestamptz,
    PRIMARY KEY (bot_id, slot, chat_id)
);
