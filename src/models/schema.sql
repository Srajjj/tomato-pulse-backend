-- 1. Customers
CREATE TABLE IF NOT EXISTS customers (
    id BIGSERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
            email VARCHAR(150) UNIQUE,
                password_hash TEXT NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                    );

                    -- 2. Restaurants
                    CREATE TABLE IF NOT EXISTS restaurants (
                        id BIGSERIAL PRIMARY KEY,
                            name VARCHAR(150) NOT NULL,
                                email VARCHAR(150) UNIQUE NOT NULL,
                                    password_hash TEXT NOT NULL,
                                        latitude DOUBLE PRECISION,
                                            longitude DOUBLE PRECISION,
                                                created_at TIMESTAMPTZ DEFAULT NOW()
                                                );

                                                -- 3. Riders
                                                CREATE TABLE IF NOT EXISTS riders (
                                                    id BIGSERIAL PRIMARY KEY,
                                                        name VARCHAR(100) NOT NULL,
                                                            email VARCHAR(150) UNIQUE NOT NULL,
                                                                password_hash TEXT NOT NULL,
                                                                    capacity INTEGER NOT NULL DEFAULT 2,
                                                                        is_available BOOLEAN DEFAULT TRUE,
                                                                            last_seen TIMESTAMPTZ,
                                                                                created_at TIMESTAMPTZ DEFAULT NOW()
                                                                                );

                                                                                -- 4. Extend existing orders table
                                                                                ALTER TABLE orders
                                                                                ADD COLUMN IF NOT EXISTS customer_id BIGINT REFERENCES customers(id),
                                                                                ADD COLUMN IF NOT EXISTS restaurant_id BIGINT REFERENCES restaurants(id),
                                                                                ADD COLUMN IF NOT EXISTS rider_id BIGINT REFERENCES riders(id),
                                                                                ADD COLUMN IF NOT EXISTS total NUMERIC(10,2) DEFAULT 0,
                                                                                ADD COLUMN IF NOT EXISTS idempotency_key TEXT UNIQUE;

                                                                                -- 5. Rider location history
                                                                                CREATE TABLE IF NOT EXISTS rider_locations (
                                                                                    id BIGSERIAL PRIMARY KEY,
                                                                                        rider_id BIGINT NOT NULL REFERENCES riders(id),
                                                                                            latitude DOUBLE PRECISION NOT NULL,
                                                                                                longitude DOUBLE PRECISION NOT NULL,
                                                                                                    recorded_at TIMESTAMPTZ DEFAULT NOW()
                                                                                                    );

                                                                                                    CREATE INDEX IF NOT EXISTS idx_rider_locations_rider_time
                                                                                                    ON rider_locations(rider_id, recorded_at DESC);

                                                                                                    -- 6. Dispatch offers
                                                                                                    CREATE TABLE IF NOT EXISTS dispatch_offers (
                                                                                                        id BIGSERIAL PRIMARY KEY,
                                                                                                            order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                                                                                                                rider_id BIGINT NOT NULL REFERENCES riders(id),
                                                                                                                    status VARCHAR(20) NOT NULL DEFAULT 'pending',
                                                                                                                        expires_at TIMESTAMPTZ NOT NULL,
                                                                                                                            created_at TIMESTAMPTZ DEFAULT NOW(),
                                                                                                                                UNIQUE(order_id, rider_id)
                                                                                                                                );

                                                                                                                                -- 7. Payments
                                                                                                                                CREATE TABLE IF NOT EXISTS payments (
                                                                                                                                    id BIGSERIAL PRIMARY KEY,
                                                                                                                                        order_id BIGINT NOT NULL UNIQUE REFERENCES orders(id),
                                                                                                                                            amount NUMERIC(10,2) NOT NULL,
                                                                                                                                                status VARCHAR(30) NOT NULL DEFAULT 'pending',
                                                                                                                                                    provider_event_id TEXT UNIQUE,
                                                                                                                                                        created_at TIMESTAMPTZ DEFAULT NOW()
                                                                                                                                                        );

                                                                                                                                                        -- 8. Order events
                                                                                                                                                        CREATE TABLE IF NOT EXISTS order_events (
                                                                                                                                                            id BIGSERIAL PRIMARY KEY,
                                                                                                                                                                order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                                                                                                                                                                    event_type VARCHAR(50) NOT NULL,
                                                                                                                                                                        event_data JSONB DEFAULT '{}'::jsonb,
                                                                                                                                                                            created_at TIMESTAMPTZ DEFAULT NOW()
                                                                                                                                                                            );
                                                                                                                                                                            