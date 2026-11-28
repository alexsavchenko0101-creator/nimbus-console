/** Persistent owner-managed token rates for the hosted Nimbus API. */
export function createNimbusModelRateStore(pool) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('A PostgreSQL pool is required.');

  return {
    async list() {
      const result = await pool.query(`
        SELECT model_id, input_kopecks_per_million, output_kopecks_per_million,
               cache_write_5m_kopecks_per_million, cache_write_1h_kopecks_per_million,
               cache_read_kopecks_per_million, enabled
        FROM nimbus_model_rates
      `);
      return result.rows.map(row => ({
        modelId: row.model_id,
        inputKopecksPerMillion: row.input_kopecks_per_million,
        outputKopecksPerMillion: row.output_kopecks_per_million,
        cacheWrite5mKopecksPerMillion: row.cache_write_5m_kopecks_per_million,
        cacheWrite1hKopecksPerMillion: row.cache_write_1h_kopecks_per_million,
        cacheReadKopecksPerMillion: row.cache_read_kopecks_per_million,
        enabled: row.enabled
      }));
    },

    async upsert({ modelId, inputKopecksPerMillion, outputKopecksPerMillion, cacheWrite5mKopecksPerMillion, cacheWrite1hKopecksPerMillion, cacheReadKopecksPerMillion, enabled, updatedBy }) {
      const result = await pool.query(`
        INSERT INTO nimbus_model_rates (
          model_id,
          input_kopecks_per_million,
          output_kopecks_per_million,
          cache_write_5m_kopecks_per_million,
          cache_write_1h_kopecks_per_million,
          cache_read_kopecks_per_million,
          enabled,
          updated_by,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
        ON CONFLICT (model_id) DO UPDATE SET
          input_kopecks_per_million = EXCLUDED.input_kopecks_per_million,
          output_kopecks_per_million = EXCLUDED.output_kopecks_per_million,
          cache_write_5m_kopecks_per_million = EXCLUDED.cache_write_5m_kopecks_per_million,
          cache_write_1h_kopecks_per_million = EXCLUDED.cache_write_1h_kopecks_per_million,
          cache_read_kopecks_per_million = EXCLUDED.cache_read_kopecks_per_million,
          enabled = EXCLUDED.enabled,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()
        RETURNING model_id, input_kopecks_per_million, output_kopecks_per_million,
                  cache_write_5m_kopecks_per_million, cache_write_1h_kopecks_per_million,
                  cache_read_kopecks_per_million, enabled
      `, [modelId, inputKopecksPerMillion, outputKopecksPerMillion, cacheWrite5mKopecksPerMillion, cacheWrite1hKopecksPerMillion, cacheReadKopecksPerMillion, enabled, updatedBy]);

      const row = result.rows[0];
      return {
        modelId: row.model_id,
        inputKopecksPerMillion: row.input_kopecks_per_million,
        outputKopecksPerMillion: row.output_kopecks_per_million,
        cacheWrite5mKopecksPerMillion: row.cache_write_5m_kopecks_per_million,
        cacheWrite1hKopecksPerMillion: row.cache_write_1h_kopecks_per_million,
        cacheReadKopecksPerMillion: row.cache_read_kopecks_per_million,
        enabled: row.enabled
      };
    }
  };
}
