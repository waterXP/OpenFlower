import type { MigrationInterface, QueryRunner } from 'typeorm';

// Older KM voice presets kept only the private WAV excerpt. Reuse those bytes
// without moving them or claiming we can recover a longer source recording.
export class KmRecordingHistory1795686400002 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      INSERT INTO audio_generation (userId, mode, model, text, format, audioUrl, status, createdAt)
      SELECT v.userId, 'recording', 'voice-sample', v.name, 'wav', v.sampleUrl, 2, v.createdAt
      FROM audio_voice v
      LEFT JOIN audio_generation g
        ON g.userId = v.userId AND g.mode = 'recording' AND g.audioUrl = v.sampleUrl
      WHERE v.mode = 'voice_clone' AND v.serviceModel = 'seed-audio-1.0'
        AND v.credentialScope = CONCAT('km:', v.userId) AND v.creationVerified = 1
        AND v.metadata IS NULL AND v.upstreamVoiceId IS NULL
        AND v.sampleUrl REGEXP CONCAT('^private-audio:', v.userId, '_[0-9a-f-]{36}[.]wav$')
        AND g.id IS NULL
      ORDER BY v.id
    `);
  }

  async down(_queryRunner: QueryRunner) {
    // The recording may be the last remaining reference after a preset was deleted.
  }
}
