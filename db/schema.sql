
SET NAMES utf8mb4;

CREATE TABLE `roles` (
  `code` varchar(20) NOT NULL,
  `title` varchar(60) NOT NULL,
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `accent_categories` (
  `name` varchar(50) NOT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_statuses` (
  `code` varchar(20) NOT NULL,
  `title` varchar(60) NOT NULL,
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(80) NOT NULL,
  `email` varchar(254) NOT NULL,
  `phone` varchar(30) NOT NULL DEFAULT '',
  `password_hash` varchar(100) NOT NULL,
  `email_verified_at` datetime DEFAULT NULL,
  `email_pending` tinyint(1) NOT NULL DEFAULT 0,
  `mail_token_hash` binary(32) DEFAULT NULL,
  `mail_token_expires_at` datetime DEFAULT NULL,
  `session_version` int unsigned NOT NULL DEFAULT 0,
  `role` varchar(20) NOT NULL DEFAULT 'customer',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`),
  UNIQUE KEY `users_mail_token_hash` (`mail_token_hash`),
  KEY `users_role_fk` (`role`),
  CONSTRAINT `users_role_fk` FOREIGN KEY (`role`) REFERENCES `roles` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `sessions` (
  `sid` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires` bigint unsigned NOT NULL,
  `data` json NOT NULL,
  PRIMARY KEY (`sid`),
  KEY `session_expiry` (`expires`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `atmospheres` (
  `id` varchar(50) NOT NULL,
  `title` varchar(255) NOT NULL,
  `subtitle` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `image` varchar(255) NOT NULL,
  `base_accord` json NOT NULL,
  `price_per_ml` decimal(10,2) NOT NULL DEFAULT '1.50',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `accents` (
  `id` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `category` varchar(50) NOT NULL,
  `description` text NOT NULL,
  `price_per_ml` decimal(10,2) NOT NULL DEFAULT '0.20',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  KEY `accents_category_fk` (`category`),
  CONSTRAINT `accents_category_fk` FOREIGN KEY (`category`) REFERENCES `accent_categories` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `atmosphere_accents` (
  `atmosphere_id` varchar(50) NOT NULL,
  `accent_id` varchar(50) NOT NULL,
  PRIMARY KEY (`atmosphere_id`,`accent_id`),
  KEY `accent_id` (`accent_id`),
  CONSTRAINT `atmosphere_accents_ibfk_1` FOREIGN KEY (`atmosphere_id`) REFERENCES `atmospheres` (`id`) ON DELETE CASCADE,
  CONSTRAINT `atmosphere_accents_ibfk_2` FOREIGN KEY (`accent_id`) REFERENCES `accents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `bottles` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `volume_ml` smallint unsigned NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `bottle_variant` (`name`,`volume_ml`),
  CONSTRAINT `bottles_chk_1` CHECK ((`volume_ml` > 0)),
  CONSTRAINT `bottles_chk_2` CHECK ((`price` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `cart_items` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int unsigned NOT NULL,
  `atmosphere_id` varchar(50) NOT NULL,
  `accent_id` varchar(50) NOT NULL,
  `bottle_id` int unsigned NOT NULL,
  `perfume_name` varchar(80) NOT NULL,
  `quantity` smallint unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `atmosphere_id` (`atmosphere_id`),
  KEY `accent_id` (`accent_id`),
  KEY `bottle_id` (`bottle_id`),
  CONSTRAINT `cart_items_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `cart_items_ibfk_2` FOREIGN KEY (`atmosphere_id`) REFERENCES `atmospheres` (`id`),
  CONSTRAINT `cart_items_ibfk_3` FOREIGN KEY (`accent_id`) REFERENCES `accents` (`id`),
  CONSTRAINT `cart_items_ibfk_4` FOREIGN KEY (`bottle_id`) REFERENCES `bottles` (`id`),
  CONSTRAINT `cart_items_chk_1` CHECK ((`quantity` between 1 and 20))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `orders` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int unsigned NOT NULL,
  `checkout_key` char(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  `customer_name` varchar(80) NOT NULL,
  `phone` varchar(30) NOT NULL,
  `comment` varchar(500) NOT NULL DEFAULT '',
  `status` varchar(20) NOT NULL DEFAULT 'new',
  `total_minor` bigint unsigned NOT NULL,
  `currency` char(3) NOT NULL DEFAULT 'BYN',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `checkout_once` (`user_id`,`checkout_key`),
  KEY `orders_status_date` (`status`,`created_at`),
  KEY `orders_created` (`created_at`),
  CONSTRAINT `orders_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `orders_status_fk` FOREIGN KEY (`status`) REFERENCES `order_statuses` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_items` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `order_id` int unsigned NOT NULL,
  `atmosphere_id` varchar(50) NOT NULL,
  `accent_id` varchar(50) NOT NULL,
  `bottle_id` int unsigned NOT NULL,
  `atmosphere_title` varchar(255) NOT NULL,
  `accent_name` varchar(100) NOT NULL,
  `bottle_name` varchar(100) NOT NULL,
  `volume_ml` smallint unsigned NOT NULL,
  `perfume_name` varchar(80) NOT NULL,
  `quantity` smallint unsigned NOT NULL,
  `unit_minor` bigint unsigned NOT NULL,
  PRIMARY KEY (`id`),
  KEY `order_id` (`order_id`),
  KEY `atmosphere_id` (`atmosphere_id`),
  KEY `accent_id` (`accent_id`),
  KEY `bottle_id` (`bottle_id`),
  CONSTRAINT `order_items_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `order_items_ibfk_2` FOREIGN KEY (`atmosphere_id`) REFERENCES `atmospheres` (`id`),
  CONSTRAINT `order_items_ibfk_3` FOREIGN KEY (`accent_id`) REFERENCES `accents` (`id`),
  CONSTRAINT `order_items_ibfk_4` FOREIGN KEY (`bottle_id`) REFERENCES `bottles` (`id`),
  CONSTRAINT `order_items_chk_1` CHECK ((`quantity` between 1 and 20))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_status_transitions` (
  `from_status` varchar(20) NOT NULL,
  `to_status` varchar(20) NOT NULL,
  `role_code` varchar(20) NOT NULL,
  PRIMARY KEY (`from_status`,`to_status`,`role_code`),
  KEY `to_status` (`to_status`),
  KEY `role_code` (`role_code`),
  CONSTRAINT `order_status_transitions_ibfk_1` FOREIGN KEY (`from_status`) REFERENCES `order_statuses` (`code`),
  CONSTRAINT `order_status_transitions_ibfk_2` FOREIGN KEY (`to_status`) REFERENCES `order_statuses` (`code`),
  CONSTRAINT `order_status_transitions_ibfk_3` FOREIGN KEY (`role_code`) REFERENCES `roles` (`code`),
  CONSTRAINT `order_status_transitions_chk_1` CHECK ((`from_status` <> `to_status`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_status_history` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` int unsigned NOT NULL,
  `from_status` varchar(20) DEFAULT NULL,
  `to_status` varchar(20) NOT NULL,
  `actor_id` int unsigned DEFAULT NULL,
  `event_kind` varchar(20) NOT NULL,
  `changed_at` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `from_status` (`from_status`),
  KEY `to_status` (`to_status`),
  KEY `actor_id` (`actor_id`),
  KEY `history_order` (`order_id`,`id`),
  CONSTRAINT `order_status_history_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `order_status_history_ibfk_2` FOREIGN KEY (`from_status`) REFERENCES `order_statuses` (`code`),
  CONSTRAINT `order_status_history_ibfk_3` FOREIGN KEY (`to_status`) REFERENCES `order_statuses` (`code`),
  CONSTRAINT `order_status_history_ibfk_4` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`),
  CONSTRAINT `order_status_history_chk_1` CHECK ((`event_kind` in (_utf8mb4'created',_utf8mb4'changed',_utf8mb4'migration')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `schema_migrations` (
  `name` varchar(180) NOT NULL,
  `applied_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Reference data and demonstration catalogue. No accounts or orders.
START TRANSACTION;
INSERT INTO roles VALUES ('customer', 'Покупатель'), ('admin', 'Администратор');
INSERT INTO order_statuses VALUES ('new', 'Новый'), ('processing', 'В работе'), ('completed', 'Завершён'), ('cancelled', 'Отменён');
INSERT INTO order_status_transitions VALUES
('new', 'processing', 'admin'), ('new', 'cancelled', 'admin'),
('processing', 'completed', 'admin'), ('processing', 'cancelled', 'admin'),
('new', 'cancelled', 'customer');
INSERT INTO accent_categories (name) VALUES
('Свежесть'), ('Пряность'), ('Сладость'), ('Загадочность'), ('Текстура'), ('Пудровость'), ('Травы');
INSERT INTO atmospheres (id, title, subtitle, description, image, base_accord) VALUES
('pine_forest', 'Утро в сосновом лесу', 'Свежий, древесно-озоновый аромат', 'Прохладный утренний туман, запах влажной хвои, чистый озоновый воздух и теплая смола.', 'images/pine.png', '["Сибирская сосна", "Озон", "Влажная древесина", "Белый мускус"]'),
('amalfi_sunset', 'Закат на побережье Амальфи', 'Яркий, цитрусово-морской аромат', 'Морской бриз, сочные итальянские цитрусы и согретые солнцем цветы нероли.', 'images/amalfi.png', '["Сицилийский лимон", "Морская соль", "Нероли", "Серая амбра"]'),
('cozy_fireplace', 'Уютный вечер у камина', 'Теплый, пряный, древесный аромат', 'Потрескивание дров, мягкий плед, дымные ноты, пряный чабрец и сладковатая ваниль.', 'images/fireplace.png', '["Дымный кедр", "Гвоздика", "Амбра", "Бобы тонка"]'),
('paris_coffee', 'Парижская кофейня', 'Гурманский, мягкий, цветочный аромат', 'Запах свежеобжаренных зерен, сливочных круассанов и нежного букета цветов на столе.', 'images/paris.png', '["Черный кофе", "Сливки", "Дамасская роза", "Сандал"]');

INSERT INTO accents (id, name, category, description) VALUES
('bergamot', 'Бергамот', 'Свежесть', 'Искристый цитрусовый акцент, придающий старту аромата сочность.'),
('pink_pepper', 'Розовый перец', 'Пряность', 'Легкая пряная пикантность с сухими древесными оттенками.'),
('green_tea', 'Зеленый чай', 'Свежесть', 'Травянистая прохлада и чувство чистоты.'),
('mint', 'Мята', 'Свежесть', 'Ледяной, бодрящий штрих для верхней ноты.'),
('vanilla', 'Мадагаскарская ваниль', 'Сладость', 'Мягкое, обволакивающее тепло без излишней приторности.'),
('incense', 'Ладан', 'Загадочность', 'Глубокий, смолисто-дымный шлейф для медитативного настроения.'),
('suede', 'Белая замша', 'Текстура', 'Бархатистая, мягкая кожаная нота для дорогого звучания.'),
('iris', 'Ирис', 'Пудровость', 'Элегантный, слегка сухой пудрово-цветочный акцент.'),
('rosemary', 'Розмарин', 'Травы', 'Ароматный пряно-смолистый травяной нюанс.'),
('cardamom', 'Кардамон', 'Пряность', 'Теплый специевый акцент с лимонным подтоном.');

INSERT INTO atmosphere_accents (atmosphere_id, accent_id) VALUES
('pine_forest', 'bergamot'),
('pine_forest', 'pink_pepper'),
('pine_forest', 'green_tea'),
('pine_forest', 'mint'),
('amalfi_sunset', 'bergamot'),
('amalfi_sunset', 'mint'),
('amalfi_sunset', 'iris'),
('amalfi_sunset', 'rosemary'),
('cozy_fireplace', 'vanilla'),
('cozy_fireplace', 'pink_pepper'),
('cozy_fireplace', 'incense'),
('cozy_fireplace', 'suede'),
('paris_coffee', 'vanilla'),
('paris_coffee', 'iris'),
('paris_coffee', 'suede'),
('paris_coffee', 'cardamom');
INSERT INTO bottles (name, volume_ml, price) VALUES
  ('Классический', 30, 10.00), 
  ('Классический', 50, 14.00),
  ('Классический', 100, 20.00), 
  ('Гранёный', 30, 15.00),
  ('Гранёный', 50, 19.00), 
  ('Гранёный', 100, 27.00);

INSERT INTO atmospheres (id, title, subtitle, description, image, base_accord, price_per_ml, active) VALUES
(
  'montmartre_roofs',
  'Крыши Монмартра',
  'Воздушный, романтичный, урбанистический аромат',
  'Прохладный парижский ветер, запах черепицы, утренний озон и едва уловимый шлейф свежих цветов из уличных кафе.',
  'images/montmartre.png',
  '["Парижский озон", "Сухая черепица", "Белый мускус", "Утренний бриз"]',
  1.65,
  1
),
(
  'abandoned_greenhouse',
  'Заброшенный оранжерейный комплекс',
  'Влажный, зелёно-стеклянный, мшистый аромат',
  'Запах влажной земли, треснувшего стекла, диких тропических лиан и густого лесного мха под старым куполом.',
  'images/greenhouse.png',
  '["Влажная земля", "Дикий мох", "Стеклянная оранжерея", "Тропические стебли"]',
  1.70,
  1
),
(
  'nordic_storm',
  'Шторм на северном мысе',
  'Минерально-морской, ледяной аромат',
  'Соленые брызги океана, мокрые прибрежные скалы, холодный порывистый ветер и прохлада дикого севера.',
  'images/storm.png',
  '["Морская пена", "Мокрый гранит", "Озон", "Дрейфующая древесина"]',
  1.60,
  1
),
(
  'mountain_fog',
  'Туманный рассвет в горах',
  'Прохладный, минерально-озоновый аромат',
  'Разреженный горный воздух, холодные скалы, влажный туман и утренняя роса на альпийских травах.',
  'images/mountain_fog.png',
  '["Горный воздух", "Альпийская роса", "Холодные скалы", "Белый кедр"]',
  1.75,
  1
),
(
  'olive_grove',
  'Полдень в оливковой роще',
  'Теплый, древесно-травяной, солнечный аромат',
  'Прогретая солнцем оливковая древесина, сухая средиземноморская трава и горячий сухой ветер.',
  'images/olive_grove.png',
  '["Оливковое дерево", "Сухая трава", "Средиземноморский ветер", "Теплая смола"]',
  1.55,
  1
),
(
  'kyoto_sakura',
  'Цветение в Киото',
  'Нежный, акварельно-цветочный аромат',
  'Первые лучи солнца в императорском саду, легкий ветерок с лепестками сакуры и прохлада бамбуковой рощи.',
  'images/sakura.png',
  '["Лепестки сакуры", "Зеленый бамбук", "Утренняя роса", "Белый шелк"]',
  1.65,
  1
),
(
  'first_frost',
  'Первые заморозки',
  'Звонкий, ледяной, хрустальный аромат',
  'Хрустящий иней на опавших листьях, замерзшие ягоды, чистый морозный воздух и прозрачная тишина.',
  'images/first_frost.png',
  '["Ледяной иней", "Морозный воздух", "Замерзшие ягоды", "Сухие листья"]',
  1.60,
  1
),
(
  'city_solitude',
  'Одиночество в мегаполисе',
  'Меланхоличный, минерально-замшевый аромат',
  'Тихий дождь за окном высотки, остывший кофе, мокрый асфальт и мягкое звучание урбанистической тишины.',
  'images/city_solitude.png',
  '["Мокрый асфальт", "Остывший кофе", "Замшевый плащ", "Минеральный озон"]',
  1.80,
  1
),
(
  'summer_nostalgia',
  'Ностальгия по лету',
  'Солнечный, фруктово-травяной аромат',
  'Аромат скошенной травы, прогретой солнцем кожи, сухих луговых цветов и сладковатого вечернего тепла.',
  'images/summer_nostalgia.png',
  '["Скошенная трава", "Луговые цветы", "Солнечный теплообмен", "Сухой сенокос"]',
  1.50,
  1
),
(
  'presentiment_of_change',
  'Предчувствие перемен',
  'Искристый, озоново-пряный аромат',
  'Запах свежего ветра перед грозой, электрические искры в воздухе и пьянящее ощущение нового этапа.',
  'images/change.png',
  '["Грозовой озон", "Электрический ветер", "Горький цитрус", "Прозрачный мускус"]',
  1.70,
  1
),
(
  'absolute_calm',
  'Абсолютный штиль',
  'Мирный, акварельно-древесный аромат',
  'Зеркальная гладь лесного озера, неподвижный чистый воздух и мягкие древесные полутона безмятежности.',
  'images/absolute_calm.png',
  '["Озерная гладь", "Светлый сандал", "Прозрачная вода", "Белый амбретта"]',
  1.65,
  1
),
(
  'forgotten_dream',
  'Забытый сон',
  'Загадочный, пудрово-дымный аромат',
  'Невесомое ощущение утреннего пробуждения, едва уловимый дымчатый шлейф и шелковистая пудровая дымка.',
  'images/forgotten_dream.png',
  '["Пудровая дымка", "Дымчатый ирис", "Шелковый мускус", "Мягкий ладан"]',
  1.75,
  1
);

-- 2. Привязка доступных акцентов из каталога
INSERT INTO atmosphere_accents (atmosphere_id, accent_id) VALUES
-- Крыши Монмартра
('montmartre_roofs', 'bergamot'),
('montmartre_roofs', 'pink_pepper'),
('montmartre_roofs', 'iris'),

-- Заброшенный оранжерейный комплекс
('abandoned_greenhouse', 'green_tea'),
('abandoned_greenhouse', 'rosemary'),
('abandoned_greenhouse', 'incense'),

-- Шторм на северном мысе
('nordic_storm', 'bergamot'),
('nordic_storm', 'mint'),
('nordic_storm', 'green_tea'),
('nordic_storm', 'pink_pepper'),

-- Туманный рассвет в горах
('mountain_fog', 'mint'),
('mountain_fog', 'green_tea'),
('mountain_fog', 'rosemary'),

-- Полдень в оливковой роще
('olive_grove', 'rosemary'),
('olive_grove', 'cardamom'),
('olive_grove', 'bergamot'),

-- Цветение в Киото
('kyoto_sakura', 'iris'),
('kyoto_sakura', 'green_tea'),
('kyoto_sakura', 'bergamot'),
('kyoto_sakura', 'vanilla'),

-- Первые заморозки
('first_frost', 'mint'),
('first_frost', 'pink_pepper'),
('first_frost', 'iris'),

-- Одиночество в мегаполисе
('city_solitude', 'suede'),
('city_solitude', 'cardamom'),
('city_solitude', 'pink_pepper'),

-- Ностальгия по лету
('summer_nostalgia', 'vanilla'),
('summer_nostalgia', 'bergamot'),
('summer_nostalgia', 'green_tea'),

-- Предчувствие перемен
('presentiment_of_change', 'pink_pepper'),
('presentiment_of_change', 'bergamot'),
('presentiment_of_change', 'cardamom'),

-- Абсолютный штиль
('absolute_calm', 'green_tea'),
('absolute_calm', 'iris'),
('absolute_calm', 'vanilla'),

-- Забытый сон
('forgotten_dream', 'incense'),
('forgotten_dream', 'iris'),
('forgotten_dream', 'suede'),
('forgotten_dream', 'vanilla');

-- This installation includes migrations 001-006.
INSERT INTO schema_migrations (name) VALUES
('001_constructor.sql:1'),
('001_constructor.sql:2'),
('001_constructor.sql:3'),
('001_constructor.sql:4'),
('002_customer_orders.sql:1'),
('002_customer_orders.sql:2'),
('002_customer_orders.sql:3'),
('002_customer_orders.sql:4'),
('002_customer_orders.sql:5'),
('003_catalog_visibility.sql:1'),
('003_catalog_visibility.sql:2'),
('004_storage.sql:1'),
('004_storage.sql:2'),
('004_storage.sql:3'),
('004_storage.sql:4'),
('004_storage.sql:5'),
('004_storage.sql:6'),
('004_storage.sql:7'),
('004_storage.sql:8'),
('004_storage.sql:9'),
('004_storage.sql:10'),
('004_storage.sql:11'),
('004_storage.sql:12'),
('004_storage.sql:13'),
('004_storage.sql:14'),
('004_storage.sql:15'),
('004_storage.sql:16'),
('005_new_atmospheres.sql:1'),
('005_new_atmospheres.sql:2'),
('006_account_email.sql:1');
COMMIT;
