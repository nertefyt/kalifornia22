CREATE TABLE IF NOT EXISTS categories (
                                        id          SERIAL PRIMARY KEY,
                                        name        VARCHAR(150) NOT NULL,
  slug        VARCHAR(150) NOT NULL UNIQUE,
  sort_order  INT NOT NULL DEFAULT 0
  );


CREATE TABLE IF NOT EXISTS products (
                                      id          SERIAL PRIMARY KEY,
                                      category_id INT REFERENCES categories(id) ON DELETE SET NULL,
  name        VARCHAR(200) NOT NULL,
  description TEXT,
  price       NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  image_url   VARCHAR(500),
  is_active   BOOLEAN NOT NULL DEFAULT true
  );


ALTER TABLE products ADD COLUMN IF NOT EXISTS composition TEXT;


ALTER TABLE products ADD COLUMN IF NOT EXISTS weight VARCHAR(50);


CREATE INDEX IF NOT EXISTS idx_products_category_id
  ON products (category_id);


CREATE INDEX IF NOT EXISTS idx_products_is_active
  ON products (is_active);


CREATE TABLE IF NOT EXISTS promocodes (
                                        id                SERIAL PRIMARY KEY,
                                        code              VARCHAR(50) NOT NULL UNIQUE,
  discount_type     VARCHAR(20) NOT NULL
  CHECK (discount_type IN ('percent', 'fixed')),
  discount_value    NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  min_order_amount  NUMERIC(10, 2) NOT NULL DEFAULT 0,
  usage_limit       INT,
  times_used        INT NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT true
  );


CREATE TABLE IF NOT EXISTS orders (
                                    id               SERIAL PRIMARY KEY,
                                    customer_name    VARCHAR(150) NOT NULL,
  customer_phone   VARCHAR(30) NOT NULL,
  delivery_type    VARCHAR(20) NOT NULL
  CHECK (delivery_type IN ('delivery', 'pickup')),
  address          TEXT,
  total_amount     NUMERIC(10, 2) NOT NULL,
  discount_amount  NUMERIC(10, 2) NOT NULL DEFAULT 0,
  promocode_used   VARCHAR(50),
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  );


CREATE TABLE IF NOT EXISTS order_items (
                                         id           SERIAL PRIMARY KEY,
                                         order_id     INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INT REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(200) NOT NULL,
  unit_price   NUMERIC(10, 2) NOT NULL,
  quantity     INT NOT NULL CHECK (quantity > 0)
  );

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON order_items (order_id);


CREATE TABLE IF NOT EXISTS product_variants (
                                              id         SERIAL PRIMARY KEY,
                                              product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name       VARCHAR(60) NOT NULL,
  price      NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  weight     VARCHAR(50),
  sort_order INT NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (product_id, name)
  );
CREATE INDEX IF NOT EXISTS idx_product_variants_product ON product_variants (product_id);

CREATE TABLE IF NOT EXISTS modifier_groups (
                                             id         SERIAL PRIMARY KEY,
                                             name       VARCHAR(80) NOT NULL,
  min_select INT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select INT NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  is_active  BOOLEAN NOT NULL DEFAULT true,
  CHECK (min_select <= max_select)
  );

CREATE TABLE IF NOT EXISTS modifiers (
                                       id         SERIAL PRIMARY KEY,
                                       group_id   INT NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  name       VARCHAR(80) NOT NULL,
  price      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  sort_order INT NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (group_id, name)
  );
CREATE INDEX IF NOT EXISTS idx_modifiers_group ON modifiers (group_id);

CREATE TABLE IF NOT EXISTS product_modifier_groups (
                                                     product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  group_id   INT NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, group_id)
  );

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_id   INT REFERENCES product_variants(id) ON DELETE SET NULL;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_name VARCHAR(60);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS options      JSONB NOT NULL DEFAULT '[]'::jsonb;
