-- Схема v3: пять таблиц по разделу 2.2 курсовой работы.
-- SQLite >= 3.37 с JSON-функциями; выполнить один раз как первую миграцию.
-- foreign_keys и busy_timeout также устанавливаются на КАЖДОМ соединении.
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 3000;

BEGIN;

CREATE TABLE ingredients (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    normalized_name TEXT NOT NULL UNIQUE
        CHECK (length(normalized_name) BETWEEN 1 AND 120),
    -- Только проверенные эквивалентные названия; не замены продуктов.
    aliases_json TEXT NOT NULL DEFAULT '[]'
        CHECK (CASE WHEN json_valid(aliases_json)
            THEN json_type(aliases_json) = 'array' ELSE 0 END),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE recipes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
    normalized_title TEXT NOT NULL CHECK (length(normalized_title) BETWEEN 1 AND 200),
    description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
    category TEXT NOT NULL CHECK (category IN (
        'soups', 'salads', 'main', 'appetizers', 'breakfast',
        'desserts', 'baking', 'drinks', 'preserves', 'sauces', 'multicooker',
        'steamer', 'airgrill', 'decorations', 'dairy', 'marinades'
    )),
    cooking_time_minutes INTEGER CHECK (cooking_time_minutes > 0),
    servings INTEGER CHECK (servings > 0),
    image_url TEXT CHECK (length(image_url) <= 2048),
    -- Массив непустых строк; пустой массив означает отсутствие шагов в источнике.
    steps_json TEXT NOT NULL
        CHECK (CASE WHEN json_valid(steps_json)
            THEN json_type(steps_json) = 'array'
            ELSE 0 END),
    source_dataset TEXT NOT NULL CHECK (length(trim(source_dataset)) BETWEEN 1 AND 200),
    source_record_id TEXT NOT NULL CHECK (length(trim(source_record_id)) BETWEEN 1 AND 200),
    source_url TEXT NOT NULL CHECK (length(source_url) BETWEEN 1 AND 2048),
    source_license TEXT NOT NULL CHECK (length(trim(source_license)) BETWEEN 1 AND 200),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (source_dataset, source_record_id)
) STRICT;

CREATE TABLE recipe_ingredients (
    recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 1),
    ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    original_name TEXT NOT NULL CHECK (length(trim(original_name)) BETWEEN 1 AND 200),
    amount_text TEXT CHECK (length(amount_text) <= 200),
    PRIMARY KEY (recipe_id, ingredient_id)
) STRICT;

CREATE TABLE favorites (
    -- SHA-256 случайного session token из HttpOnly cookie; не IP и не user-agent.
    session_hash TEXT NOT NULL
        CHECK (length(session_hash) = 64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
    recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (session_hash, recipe_id)
) STRICT;

CREATE INDEX recipes_category_time_idx ON recipes(category, cooking_time_minutes, id);
CREATE INDEX recipes_title_idx ON recipes(normalized_title, id);
CREATE INDEX recipe_ingredients_lookup_idx ON recipe_ingredients(ingredient_id, recipe_id);
CREATE INDEX favorites_session_created_idx ON favorites(session_hash, created_at DESC, recipe_id);
CREATE INDEX favorites_recipe_idx ON favorites(recipe_id);

CREATE TABLE reviews (
    session_hash TEXT NOT NULL CHECK (length(session_hash) = 64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
    recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    text TEXT CHECK (text IS NULL OR length(text) BETWEEN 1 AND 1000),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (session_hash, recipe_id)
) STRICT;
CREATE INDEX reviews_recipe_created_idx ON reviews(recipe_id, created_at DESC, session_hash);
PRAGMA user_version=3;

COMMIT;
