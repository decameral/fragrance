-- Optional laboratory objects. Run in MySQL Workbench after core migrations.
DELIMITER $$

CREATE OR REPLACE VIEW `v_order_composition_details` AS
SELECT
  o.id AS order_id,
  o.created_at AS order_created_at,
  o.status AS status_code,
  os.title AS status_title,
  o.user_id,
  u.name AS customer_account_name,
  u.email AS customer_email,
  o.customer_name AS recipient_name,
  o.phone AS recipient_phone,
  o.currency,
  o.total_minor AS order_total_minor,
  oi.id AS order_item_id,
  oi.perfume_name,
  oi.atmosphere_id,
  oi.atmosphere_title,
  oi.accent_id,
  oi.accent_name,
  oi.bottle_id,
  oi.bottle_name,
  oi.volume_ml,
  oi.quantity,
  oi.unit_minor,
  (oi.quantity * oi.unit_minor) AS line_total_minor
FROM `orders` o
JOIN `order_items` oi ON oi.order_id = o.id
JOIN `users` u ON u.id = o.user_id
JOIN `order_statuses` os ON os.code = o.status$$

CREATE TABLE IF NOT EXISTS `orders_audit_history` (
  `history_id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` int unsigned NOT NULL,
  `operation_date` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `operation_type` enum('INSERT','UPDATE','DELETE') NOT NULL,
  `old_value` json DEFAULT NULL,
  `new_value` json DEFAULT NULL,
  `performed_by` varchar(120) NOT NULL,
  PRIMARY KEY (`history_id`),
  KEY `idx_orders_audit_order_id` (`order_id`),
  KEY `idx_orders_audit_op_date` (`operation_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$$

DROP TRIGGER IF EXISTS `trg_orders_after_insert`$$
CREATE TRIGGER `trg_orders_after_insert`
AFTER INSERT ON `orders`
FOR EACH ROW
BEGIN
  DECLARE v_actor varchar(120);
  SELECT COALESCE(
    (SELECT `name` FROM `users` WHERE `id` = NEW.`user_id` LIMIT 1),
    CURRENT_USER()
  ) INTO v_actor;

  INSERT INTO `orders_audit_history` (
    `order_id`,
    `operation_type`,
    `old_value`,
    `new_value`,
    `performed_by`
  ) VALUES (
    NEW.`id`,
    'INSERT',
    NULL,
    JSON_OBJECT(
      'user_id', NEW.`user_id`,
      'status', NEW.`status`,
      'total_minor', NEW.`total_minor`,
      'currency', NEW.`currency`,
      'customer_name', NEW.`customer_name`,
      'phone', NEW.`phone`,
      'comment', NEW.`comment`
    ),
    v_actor
  );
END$$

DROP TRIGGER IF EXISTS `trg_orders_after_update`$$
CREATE TRIGGER `trg_orders_after_update`
AFTER UPDATE ON `orders`
FOR EACH ROW
BEGIN
  DECLARE v_actor varchar(120);
  SELECT COALESCE(
    (SELECT `name` FROM `users` WHERE `id` = NEW.`user_id` LIMIT 1),
    CURRENT_USER()
  ) INTO v_actor;

  INSERT INTO `orders_audit_history` (
    `order_id`,
    `operation_type`,
    `old_value`,
    `new_value`,
    `performed_by`
  ) VALUES (
    NEW.`id`,
    'UPDATE',
    JSON_OBJECT(
      'status', OLD.`status`,
      'total_minor', OLD.`total_minor`,
      'currency', OLD.`currency`,
      'customer_name', OLD.`customer_name`,
      'phone', OLD.`phone`,
      'comment', OLD.`comment`
    ),
    JSON_OBJECT(
      'status', NEW.`status`,
      'total_minor', NEW.`total_minor`,
      'currency', NEW.`currency`,
      'customer_name', NEW.`customer_name`,
      'phone', NEW.`phone`,
      'comment', NEW.`comment`
    ),
    v_actor
  );
END$$

DROP TRIGGER IF EXISTS `trg_orders_after_delete`$$
CREATE TRIGGER `trg_orders_after_delete`
AFTER DELETE ON `orders`
FOR EACH ROW
BEGIN
  DECLARE v_actor varchar(120);
  SELECT COALESCE(
    (SELECT `name` FROM `users` WHERE `id` = OLD.`user_id` LIMIT 1),
    CURRENT_USER()
  ) INTO v_actor;

  INSERT INTO `orders_audit_history` (
    `order_id`,
    `operation_type`,
    `old_value`,
    `new_value`,
    `performed_by`
  ) VALUES (
    OLD.`id`,
    'DELETE',
    JSON_OBJECT(
      'user_id', OLD.`user_id`,
      'status', OLD.`status`,
      'total_minor', OLD.`total_minor`,
      'currency', OLD.`currency`,
      'customer_name', OLD.`customer_name`,
      'phone', OLD.`phone`,
      'comment', OLD.`comment`
    ),
    NULL,
    v_actor
  );
END$$

DROP FUNCTION IF EXISTS `fn_calc_composition_unit_minor`$$
CREATE FUNCTION `fn_calc_composition_unit_minor`(
  p_atmosphere_id varchar(50),
  p_accent_id varchar(50),
  p_bottle_id int unsigned
) RETURNS bigint unsigned
DETERMINISTIC
READS SQL DATA
BEGIN
  DECLARE v_atm_price decimal(10,2);
  DECLARE v_acc_price decimal(10,2);
  DECLARE v_vol smallint unsigned;
  DECLARE v_bottle_price decimal(10,2);
  DECLARE v_total_minor bigint unsigned;

  SELECT `price_per_ml` INTO v_atm_price
  FROM `atmospheres`
  WHERE `id` = p_atmosphere_id AND `active` = 1;

  SELECT `price_per_ml` INTO v_acc_price
  FROM `accents`
  WHERE `id` = p_accent_id AND `active` = 1;

  SELECT `volume_ml`, `price` INTO v_vol, v_bottle_price
  FROM `bottles`
  WHERE `id` = p_bottle_id AND `active` = 1;

  IF v_atm_price IS NULL OR v_acc_price IS NULL OR v_vol IS NULL OR v_bottle_price IS NULL THEN
    RETURN 0;
  END IF;

  SET v_total_minor = ROUND(((v_atm_price + v_acc_price) * v_vol + v_bottle_price) * 100);
  RETURN v_total_minor;
END$$

DROP PROCEDURE IF EXISTS `sp_search_orders`$$
CREATE PROCEDURE `sp_search_orders`(
  IN p_status varchar(20),
  IN p_customer_query varchar(100),
  IN p_date_from datetime,
  IN p_date_to datetime,
  IN p_min_total_minor bigint unsigned
)
BEGIN
  SELECT
    o.id,
    o.created_at,
    o.status,
    os.title AS status_title,
    o.user_id,
    u.name AS user_name,
    u.email AS user_email,
    o.customer_name,
    o.phone,
    o.total_minor,
    o.currency
  FROM `orders` o
  JOIN `users` u ON u.id = o.user_id
  JOIN `order_statuses` os ON os.code = o.status
  WHERE (p_status IS NULL OR p_status = '' OR o.status = p_status)
    AND (
      p_customer_query IS NULL
      OR p_customer_query = ''
      OR o.customer_name LIKE CONCAT('%', p_customer_query, '%')
      OR u.name LIKE CONCAT('%', p_customer_query, '%')
      OR u.email LIKE CONCAT('%', p_customer_query, '%')
    )
    AND (p_date_from IS NULL OR o.created_at >= p_date_from)
    AND (p_date_to IS NULL OR o.created_at <= p_date_to)
    AND (p_min_total_minor IS NULL OR o.total_minor >= p_min_total_minor)
  ORDER BY o.created_at DESC, o.id DESC;
END$$

DROP PROCEDURE IF EXISTS `sp_report_completed_orders`$$
CREATE PROCEDURE `sp_report_completed_orders`(
  IN p_date_from datetime,
  IN p_date_to datetime
)
BEGIN
  SELECT
    DATE(o.created_at) AS order_date,
    COUNT(DISTINCT o.id) AS completed_orders_count,
    COALESCE(SUM(oi.quantity), 0) AS total_bottles_sold,
    SUM(o.total_minor) AS total_revenue_minor,
    MAX(o.currency) AS currency
  FROM `orders` o
  LEFT JOIN `order_items` oi ON oi.order_id = o.id
  WHERE o.status = 'completed'
    AND (p_date_from IS NULL OR o.created_at >= p_date_from)
    AND (p_date_to IS NULL OR o.created_at <= p_date_to)
  GROUP BY DATE(o.created_at)
  ORDER BY order_date ASC;
END$$

DELIMITER ;
