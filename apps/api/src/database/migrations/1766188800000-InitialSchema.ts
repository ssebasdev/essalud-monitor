import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1766188800000 implements MigrationInterface {
  name = 'InitialSchema1766188800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "dni" TEXT NOT NULL UNIQUE,
        "password_hash" TEXT NOT NULL,
        "role" TEXT NOT NULL CHECK ("role" IN ('admin', 'user')),
        "last_login_at" TEXT,
        "password_changed_at" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "chk_users_dni_format" CHECK (length("dni") = 8 AND "dni" GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "sessions" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "user_id" TEXT NOT NULL,
        "token_hash" TEXT NOT NULL UNIQUE,
        "expires_at" TEXT NOT NULL,
        "revoked_at" TEXT,
        "last_used_at" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_sessions_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "idx_sessions_user_id" ON "sessions" ("user_id")`);
    await queryRunner.query(`CREATE INDEX "idx_sessions_expires_at" ON "sessions" ("expires_at")`);

    await queryRunner.query(`
      CREATE TABLE "essalud_profiles" (
        "user_id" TEXT PRIMARY KEY NOT NULL,
        "cod_centro" TEXT,
        "des_centro" TEXT,
        "nombre_completo" TEXT,
        "refresh_token_enc" TEXT,
        "access_token_enc" TEXT,
        "token_expires_at" TEXT,
        "tipo_documento" TEXT,
        "numero_documento" TEXT,
        "token_status" TEXT NOT NULL DEFAULT 'unlinked' CHECK ("token_status" IN ('unlinked', 'valid', 'expired', 'error')),
        "token_error" TEXT,
        "token_updated_at" TEXT,
        "specialties_json" TEXT,
        "specialties_fetched_at" TEXT,
        "specialties_error" TEXT,
        "telegram_chat_id" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_essalud_profiles_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "watches" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "user_id" TEXT NOT NULL,
        "cod_servicio_hosp" TEXT NOT NULL,
        "des_servicio_hosp" TEXT,
        "cod_act_sub_act" TEXT NOT NULL,
        "des_act_hosp" TEXT,
        "des_sub_act_hosp" TEXT,
        "cod_turno_deseado" TEXT NOT NULL CHECK ("cod_turno_deseado" IN ('0', '1', '2', '3')),
        "des_turno_deseado" TEXT,
        "enabled" INTEGER NOT NULL DEFAULT 1 CHECK ("enabled" IN (0, 1)),
        "available_signature" TEXT,
        "availability_json" TEXT,
        "last_checked_at" TEXT,
        "last_status" TEXT CHECK ("last_status" IS NULL OR "last_status" IN ('ok', 'error')),
        "last_error" TEXT,
        "last_available_at" TEXT,
        "last_notified_at" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_watches_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "uq_watches_user_service_shift" UNIQUE ("user_id", "cod_servicio_hosp", "cod_act_sub_act", "cod_turno_deseado"),
        CONSTRAINT "chk_watches_availability_pair" CHECK (
          ("available_signature" IS NULL AND "availability_json" IS NULL)
          OR ("available_signature" IS NOT NULL AND "availability_json" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(`CREATE INDEX "idx_watches_user_enabled" ON "watches" ("user_id", "enabled")`);

    await queryRunner.query(`
      CREATE TABLE "availability_records" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "user_id" TEXT NOT NULL,
        "watch_id" TEXT NOT NULL,
        "cod_centro" TEXT NOT NULL,
        "signature" TEXT NOT NULL,
        "total_cupos" INTEGER NOT NULL CHECK ("total_cupos" > 0),
        "slots_json" TEXT NOT NULL,
        "raw_response_json" TEXT,
        "detected_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_availability_records_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_availability_records_watch" FOREIGN KEY ("watch_id") REFERENCES "watches" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_availability_records_user_detected" ON "availability_records" ("user_id", "detected_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_availability_records_watch_detected" ON "availability_records" ("watch_id", "detected_at" DESC)`,
    );

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "user_id" TEXT NOT NULL,
        "watch_id" TEXT,
        "availability_record_id" TEXT,
        "type" TEXT NOT NULL CHECK ("type" IN ('appointment', 'error', 'system')),
        "title" TEXT NOT NULL,
        "body" TEXT NOT NULL,
        "data_json" TEXT,
        "read_at" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_notifications_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_notifications_watch" FOREIGN KEY ("watch_id") REFERENCES "watches" ("id") ON DELETE SET NULL,
        CONSTRAINT "fk_notifications_availability_record" FOREIGN KEY ("availability_record_id") REFERENCES "availability_records" ("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_notifications_user_created" ON "notifications" ("user_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notifications_user_read" ON "notifications" ("user_id", "read_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "telegram_deliveries" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "notification_id" TEXT NOT NULL UNIQUE,
        "chat_id" TEXT NOT NULL,
        "status" TEXT NOT NULL CHECK ("status" IN ('pending', 'sent', 'failed', 'not_configured')),
        "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
        "error" TEXT,
        "telegram_message_id" INTEGER,
        "last_attempt_at" TEXT,
        "sent_at" TEXT,
        "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CONSTRAINT "fk_telegram_deliveries_notification" FOREIGN KEY ("notification_id") REFERENCES "notifications" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_telegram_deliveries_status" ON "telegram_deliveries" ("status")`,
    );

    const updatedAtTables = ['users', 'essalud_profiles', 'watches', 'telegram_deliveries'];
    for (const table of updatedAtTables) {
      await queryRunner.query(`
        CREATE TRIGGER "trg_${table}_updated_at"
        AFTER UPDATE ON "${table}"
        FOR EACH ROW
        WHEN NEW."updated_at" = OLD."updated_at"
        BEGIN
          UPDATE "${table}"
          SET "updated_at" = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE "rowid" = NEW."rowid";
        END
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const updatedAtTables = ['users', 'essalud_profiles', 'watches', 'telegram_deliveries'];
    for (const table of updatedAtTables) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_${table}_updated_at"`);
    }

    await queryRunner.query(`DROP TABLE IF EXISTS "telegram_deliveries"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "notifications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "availability_records"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "watches"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "essalud_profiles"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sessions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
  }
}
