/**
 * Subscription management for Nimbus
 * This module is pending owner decision on pricing model.
 * See PRICING_OPTIONS.md for available variants.
 * Implementation will be added after owner selects Variant 1, 2, or 3 and specifies:
 * - Pricing and limits
 * - Trial period conditions
 * - Payment method (Cashera webhook, manual grant, other)
 * - Overage behavior (block, overdraft, notify)
 */

export function createNimbusSubscriptions(pool) {
  return Object.freeze({
    async getSubscription(userId) {
      const result = await pool.query(
        `SELECT s.id, s.plan_id, s.status, s.current_period_start, s.current_period_end,
                s.tokens_used_input, s.tokens_used_output, s.trial_ends_at,
                p.name as plan_name, p.price_kopecks, p.billing_period_days,
                p.monthly_input_tokens, p.monthly_output_tokens, p.allowed_models
         FROM nimbus_user_subscriptions s
         JOIN nimbus_subscription_plans p ON p.id = s.plan_id
         WHERE s.user_id = $1`,
        [userId]
      );

      if (!result.rowCount) return null;

      const row = result.rows[0];
      return {
        id: row.id,
        planId: row.plan_id,
        planName: row.plan_name,
        status: row.status,
        priceKopecks: Number(row.price_kopecks),
        billingPeriodDays: Number(row.billing_period_days),
        currentPeriodStart: new Date(row.current_period_start).toISOString(),
        currentPeriodEnd: new Date(row.current_period_end).toISOString(),
        tokensUsedInput: Number(row.tokens_used_input),
        tokensUsedOutput: Number(row.tokens_used_output),
        monthlyInputTokens: row.monthly_input_tokens ? Number(row.monthly_input_tokens) : null,
        monthlyOutputTokens: row.monthly_output_tokens ? Number(row.monthly_output_tokens) : null,
        allowedModels: row.allowed_models,
        trialEndsAt: row.trial_ends_at ? new Date(row.trial_ends_at).toISOString() : null
      };
    },

    /**
     * List available subscription plans (excluding pay-as-you-go virtual plan)
     */
    async listSubscriptionPlans() {
      const result = await pool.query(
        `SELECT id, name, price_kopecks, billing_period_days,
                monthly_input_tokens, monthly_output_tokens, allowed_models
         FROM nimbus_subscription_plans
         WHERE id != 'pay_as_you_go'
         ORDER BY price_kopecks ASC`
      );

      return result.rows.map(row => ({
        id: row.id,
        name: row.name,
        priceKopecks: Number(row.price_kopecks),
        billingPeriodDays: Number(row.billing_period_days),
        monthlyInputTokens: row.monthly_input_tokens ? Number(row.monthly_input_tokens) : null,
        monthlyOutputTokens: row.monthly_output_tokens ? Number(row.monthly_output_tokens) : null,
        allowedModels: row.allowed_models
      }));
    },

    /**
     * Subscribe user to a plan
     * Creates new subscription or updates existing one
     */
    async subscribe(userId, planId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Check if plan exists
        const plan = await client.query(
          'SELECT id, name, billing_period_days FROM nimbus_subscription_plans WHERE id = $1',
          [planId]
        );
        if (!plan.rowCount) {
          throw Object.assign(new Error('План не найден.'), { status: 404 });
        }

        const billingDays = Number(plan.rows[0].billing_period_days);
        const now = new Date();
        const periodEnd = new Date(now.getTime() + billingDays * 24 * 60 * 60 * 1000);

        // Check for existing subscription
        const existing = await client.query(
          'SELECT id, status FROM nimbus_user_subscriptions WHERE user_id = $1',
          [userId]
        );

        if (existing.rowCount) {
          // Update existing subscription
          await client.query(
            `UPDATE nimbus_user_subscriptions
             SET plan_id = $1, status = $2, current_period_start = $3, current_period_end = $4,
                 tokens_used_input = 0, tokens_used_output = 0, updated_at = now()
             WHERE user_id = $5`,
            [planId, 'active', now, periodEnd, userId]
          );
        } else {
          // Create new subscription
          await client.query(
            `INSERT INTO nimbus_user_subscriptions 
             (user_id, plan_id, status, current_period_start, current_period_end)
             VALUES ($1, $2, $3, $4, $5)`,
            [userId, planId, 'active', now, periodEnd]
          );
        }

        await client.query('COMMIT');
        return { success: true, planId, periodEnd: periodEnd.toISOString() };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    /**
     * Grant free trial to new user
     * One-time operation per user
     */
    async grantTrial(userId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Check if trial already granted
        const user = await client.query(
          'SELECT trial_granted FROM nimbus_users WHERE id = $1',
          [userId]
        );
        if (!user.rowCount) {
          throw Object.assign(new Error('Пользователь не найден.'), { status: 404 });
        }
        if (user.rows[0].trial_granted) {
          throw Object.assign(new Error('Пробный период уже использован.'), { status: 400 });
        }

        // Check for existing subscription
        const existing = await client.query(
          'SELECT id FROM nimbus_user_subscriptions WHERE user_id = $1',
          [userId]
        );
        if (existing.rowCount) {
          throw Object.assign(new Error('У пользователя уже есть подписка.'), { status: 400 });
        }

        const now = new Date();
        const trialEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000); // 14 days

        // Create trial subscription
        await client.query(
          `INSERT INTO nimbus_user_subscriptions 
           (user_id, plan_id, status, current_period_start, current_period_end, trial_ends_at)
           VALUES ($1, $2, $3, $4, $5, $5)`,
          [userId, 'free_trial', 'trial', now, trialEnd]
        );

        // Mark trial as granted
        await client.query(
          'UPDATE nimbus_users SET trial_granted = TRUE WHERE id = $1',
          [userId]
        );

        await client.query('COMMIT');
        return { success: true, trialEndsAt: trialEnd.toISOString() };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    /**
     * Check if user can make a request given their subscription limits
     * Returns { allowed: true/false, mode: 'subscription'|'pay_as_you_go', ... }
     */
    async checkSubscriptionLimits(userId, model, inputTokens, outputTokens) {
      const subscription = await this.getSubscription(userId);
      
      // No subscription = pay-as-you-go mode (use balance)
      if (!subscription) {
        return { allowed: true, mode: 'pay_as_you_go' };
      }

      // Check if subscription is active or trial
      if (!['active', 'trial'].includes(subscription.status)) {
        return { 
          allowed: false, 
          mode: 'subscription',
          reason: 'Подписка неактивна.',
          status: subscription.status
        };
      }

      // Check if subscription expired
      if (new Date(subscription.currentPeriodEnd) < new Date()) {
        return {
          allowed: false,
          mode: 'subscription',
          reason: 'Период подписки истёк.',
          expiredAt: subscription.currentPeriodEnd
        };
      }

      // Check model restrictions
      if (subscription.allowedModels && subscription.allowedModels.length > 0) {
        if (!subscription.allowedModels.includes(model)) {
          return {
            allowed: false,
            mode: 'subscription',
            reason: `Модель ${model} недоступна в текущем плане.`,
            allowedModels: subscription.allowedModels
          };
        }
      }

      // Check token limits (null = unlimited)
      if (subscription.monthlyInputTokens !== null) {
        const projectedInput = subscription.tokensUsedInput + inputTokens;
        if (projectedInput > subscription.monthlyInputTokens) {
          return {
            allowed: false,
            mode: 'subscription',
            reason: 'Превышен лимит входящих токенов.',
            limit: subscription.monthlyInputTokens,
            used: subscription.tokensUsedInput,
            requested: inputTokens,
            overage: projectedInput - subscription.monthlyInputTokens
          };
        }
      }

      if (subscription.monthlyOutputTokens !== null) {
        const projectedOutput = subscription.tokensUsedOutput + outputTokens;
        if (projectedOutput > subscription.monthlyOutputTokens) {
          return {
            allowed: false,
            mode: 'subscription',
            reason: 'Превышен лимит исходящих токенов.',
            limit: subscription.monthlyOutputTokens,
            used: subscription.tokensUsedOutput,
            requested: outputTokens,
            overage: projectedOutput - subscription.monthlyOutputTokens
          };
        }
      }

      return { 
        allowed: true, 
        mode: 'subscription',
        subscription
      };
    },

    /**
     * Record token usage for subscription
     * Called after successful API request
     */
    async recordSubscriptionUsage(userId, inputTokens, outputTokens) {
      const result = await pool.query(
        `UPDATE nimbus_user_subscriptions
         SET tokens_used_input = tokens_used_input + $2,
             tokens_used_output = tokens_used_output + $3,
             updated_at = now()
         WHERE user_id = $1 AND status IN ('active', 'trial')
         RETURNING id`,
        [userId, tokenCount(inputTokens), tokenCount(outputTokens)]
      );

      return { success: result.rowCount > 0 };
    },

    /**
     * Reset subscription period (called at billing cycle or manually)
     * Resets token counters and extends period
     */
    async resetSubscriptionPeriod(userId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const subscription = await client.query(
          `SELECT s.id, s.plan_id, s.current_period_end, p.billing_period_days
           FROM nimbus_user_subscriptions s
           JOIN nimbus_subscription_plans p ON p.id = s.plan_id
           WHERE s.user_id = $1 AND s.status IN ('active', 'trial')
           FOR UPDATE OF s`,
          [userId]
        );

        if (!subscription.rowCount) {
          await client.query('ROLLBACK');
          return { success: false, reason: 'No active subscription' };
        }

        const sub = subscription.rows[0];
        const billingDays = Number(sub.billing_period_days);
        const newPeriodStart = new Date();
        const newPeriodEnd = new Date(newPeriodStart.getTime() + billingDays * 24 * 60 * 60 * 1000);

        await client.query(
          `UPDATE nimbus_user_subscriptions
           SET current_period_start = $1,
               current_period_end = $2,
               tokens_used_input = 0,
               tokens_used_output = 0,
               updated_at = now()
           WHERE id = $3`,
          [newPeriodStart, newPeriodEnd, sub.id]
        );

        await client.query('COMMIT');
        return { 
          success: true, 
          newPeriodStart: newPeriodStart.toISOString(),
          newPeriodEnd: newPeriodEnd.toISOString()
        };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    /**
     * Expire all trials that have reached their end date
     * Should be called by background job daily
     */
    async expireTrials() {
      const result = await pool.query(
        `UPDATE nimbus_user_subscriptions
         SET status = 'expired', updated_at = now()
         WHERE status = 'trial' AND trial_ends_at < now()
         RETURNING user_id`
      );
      return { expired: result.rowCount, userIds: result.rows.map(r => r.user_id) };
    },

    /**
     * Cancel user subscription
     * Sets status to 'cancelled', but preserves access until period end
     */
    async cancelSubscription(userId) {
      const result = await pool.query(
        `UPDATE nimbus_user_subscriptions
         SET status = 'cancelled', updated_at = now()
         WHERE user_id = $1 AND status IN ('active', 'trial')
         RETURNING id, current_period_end`,
        [userId]
      );
      
      if (!result.rowCount) {
        return { success: false, reason: 'No active subscription to cancel' };
      }

      return { 
        success: true, 
        accessUntil: new Date(result.rows[0].current_period_end).toISOString()
      };
    },

    /**
     * Get pricing tier based on topup amount
     * Returns discount percentage
     */
    async getPricingTier(topupKopecks) {
      const result = await pool.query(
        `SELECT tier, discount_percent
         FROM nimbus_pricing_tiers
         WHERE min_topup_kopecks <= $1
         ORDER BY min_topup_kopecks DESC
         LIMIT 1`,
        [topupKopecks]
      );

      if (!result.rowCount) {
        return { tier: 'standard', discountPercent: 0 };
      }

      return {
        tier: result.rows[0].tier,
        discountPercent: Number(result.rows[0].discount_percent)
      };
    },

    /**
     * Apply volume discount to topup amount
     * Returns credited amount after discount
     */
    async applyVolumeDiscount(topupKopecks) {
      const tier = await this.getPricingTier(topupKopecks);
      const bonus = Math.floor(topupKopecks * tier.discountPercent / 100);
      const creditedKopecks = topupKopecks + bonus;

      return {
        topupKopecks,
        tier: tier.tier,
        discountPercent: tier.discountPercent,
        bonusKopecks: bonus,
        creditedKopecks
      };
    }
  });
}
