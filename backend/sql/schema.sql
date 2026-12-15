BEGIN;
CREATE TABLE products (
 id serial PRIMARY KEY, sku text UNIQUE NOT NULL, name text NOT NULL, category text NOT NULL,
 price numeric(10,2) NOT NULL CHECK(price>=0), source_url text NOT NULL, archived boolean NOT NULL DEFAULT false
);
CREATE TABLE inventory (
 product_id integer PRIMARY KEY REFERENCES products(id), stock integer NOT NULL DEFAULT 0 CHECK(stock>=0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sales (
 id serial PRIMARY KEY, product_id integer NOT NULL REFERENCES products(id),
 quantity integer NOT NULL CHECK(quantity>0), unit_price numeric(10,2) NOT NULL CHECK(unit_price>=0),
 sold_on date NOT NULL
);
CREATE INDEX sales_date ON sales(sold_on DESC);
CREATE INDEX sales_product ON sales(product_id);
CREATE INDEX inventory_stock ON inventory(stock);
CREATE TABLE users (
 id serial PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL,
 role text NOT NULL CHECK(role IN ('admin','manager'))
);
CREATE TABLE agents (
 id serial PRIMARY KEY, name text UNIQUE NOT NULL, key_hash text UNIQUE NOT NULL,
 role text NOT NULL DEFAULT 'viewer' CHECK(role='viewer')
);
CREATE TABLE audit_logs (
 id serial PRIMARY KEY, user_id integer REFERENCES users(id), agent_id integer REFERENCES agents(id),
 action text NOT NULL, details jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(user_id,agent_id)=1)
);
CREATE INDEX audit_time ON audit_logs(created_at DESC);
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
COMMIT;
