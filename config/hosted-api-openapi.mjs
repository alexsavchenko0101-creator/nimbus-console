const errorResponse = {
  description: 'Request failed. The JSON body contains an error message.',
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: { error: 'Invalid request.' } } }
};

const jsonResponse = (description, example) => ({
  description,
  content: { 'application/json': { schema: { type: 'object', additionalProperties: true }, ...(example ? { example } : {}) } }
});

const noContent = { description: 'Operation completed successfully.' };
const routes = [
  ['get', '/health', 'Health check', 'Returns whether the hosted API process is responding.', 'System', false, null, { ok: true }],
  ['get', '/downloads/Nimbus-Console-latest.zip', 'Download latest update archive', 'Download the latest update ZIP archive.', 'App', false, null, null],
  ['get', '/v1/app/version', 'Get desktop app version', 'Returns the current desktop release metadata and download URLs.', 'App', false, null, { version: '0.8.6', downloadFilename: 'Nimbus-Console-0.8.6-arm64.dmg' }],
  ['get', '/api/gateway/app-version', 'Get desktop app version (gateway alias)', 'Alias for the app version endpoint.', 'App', false, null, { version: '0.8.6' }],
  ['post', '/v1/auth/login', 'Log in', 'Create a Nimbus session using an email address and password. Limited to 8 combined login, registration, and password recovery attempts per minute per IP.', 'Authentication', false, { email: 'alex@example.com', password: 'secure-password' }, { accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', user: { id: 'user-id', email: 'alex@example.com' } }],
  ['post', '/v1/auth/register', 'Register', 'Create an account. Limited to 8 combined login, registration, and password recovery attempts per minute per IP.', 'Authentication', false, { email: 'alex@example.com', password: 'secure-password', name: 'Alex' }, { user: { id: 'user-id', email: 'alex@example.com' } }],
  ['post', '/v1/auth/verify-email', 'Verify email', 'Verify an email address using the token from the email.', 'Authentication', false, { token: 'verification-token-123' }, { success: true, message: 'Email successfully verified.' }],
  ['post', '/v1/auth/resend-verification', 'Resend verification email', 'Send another verification email for the authenticated account.', 'Authentication', true, null, { success: true, expiresAt: '2026-12-24T12:00:00Z' }],
  ['post', '/v1/auth/forgot-password', 'Request password reset', 'Request a password reset email. The response does not reveal whether the account exists. Limited to 8 combined login, registration, and password recovery attempts per minute per IP.', 'Authentication', false, { email: 'alex@example.com' }, { success: true, message: 'If an account exists, reset instructions will be sent.' }],
  ['post', '/v1/auth/reset-password', 'Reset password', 'Set a new password with a reset token. Limited to 8 combined login, registration, and password recovery attempts per minute per IP.', 'Authentication', false, { token: 'reset-token-456', newPassword: 'new-secure-password' }, { success: true, message: 'Password updated.' }],
  ['get', '/v1/me', 'Get current user', 'Returns the authenticated Nimbus account.', 'Account', true, null, { user: { id: 'user-id', email: 'alex@example.com', role: 'member' } }],
  ['post', '/v1/auth/refresh', 'Refresh session', 'Rotate the current access session and return the new session credentials.', 'Authentication', true, null, { accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', user: { id: 'user-id', email: 'alex@example.com' } }],
  ['post', '/v1/auth/logout', 'Log out', 'Revoke the current access token.', 'Authentication', true, null, null],
  ['get', '/v1/auth/sessions', 'List sessions', 'List sessions for the authenticated account.', 'Authentication', true, null, { sessions: [{ id: 12, createdAt: '2026-12-24T10:00:00Z' }] }],
  ['delete', '/v1/auth/sessions/{sessionId}', 'Revoke a session', 'Revoke one session belonging to the authenticated account.', 'Authentication', true, null, null],
  ['delete', '/v1/auth/sessions', 'Revoke other sessions', 'Revoke all sessions except the current session.', 'Authentication', true, null, { success: true, revokedCount: 2 }],
  ['get', '/v1/chats', 'List chats', 'List the authenticated user\'s chats. Optionally filter by projectId.', 'Chats', true, null, { chats: [{ id: 'chat-uuid', title: 'Example', model: 'claude-sonnet-5-5' }] }],
  ['post', '/v1/chats', 'Create chat', 'Create a chat for the authenticated account.', 'Chats', true, { projectId: 'project-id', model: 'claude-sonnet-5-5' }, { id: 'chat-uuid', title: 'Новый чат', model: 'claude-sonnet-5-5' }],
  ['put', '/v1/chats/{id}', 'Update chat', 'Update chat metadata or stored message arrays.', 'Chats', true, { title: 'Release planning', permissionMode: 'plan', messages: [] }, { id: 'chat-uuid', title: 'Release planning' }],
  ['delete', '/v1/chats/{id}', 'Delete chat', 'Delete one chat belonging to the authenticated account.', 'Chats', true, null, null],
  ['get', '/v1/trackers/{projectId}', 'Get project tracker', 'Get the authenticated user\'s milestones for a project.', 'Trackers', true, null, { projectId: 'project-id', milestones: [] }],
  ['put', '/v1/trackers/{projectId}', 'Save project tracker', 'Save the authenticated user\'s project milestones.', 'Trackers', true, { milestones: [] }, { projectId: 'project-id', milestones: [] }],
  ['post', '/v1/trackers/{projectId}/auto-update', 'Auto-update project tracker', 'Ask the hosted service to update project tracker data.', 'Trackers', true, { text: 'Release candidate is ready.' }, { success: true }],
  ['get', '/v1/models', 'List available models', 'List models available to the authenticated account, including applicable rates.', 'Models', true, null, { models: [{ id: 'claude-sonnet-5-5', inputKopecksPerMillion: 100 }] }],
  ['get', '/v1/images/models', 'List image generation models', 'List image generation models available to the authenticated account.', 'Models', true, null, { models: [{ id: 'image-model' }] }],
  ['post', '/v1/messages', 'Create model response', 'Send a model request through Nimbus, using either streaming or non-streaming mode.', 'Models', true, { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'Hello' }] }, { id: 'msg-id', content: [{ type: 'text', text: 'Hi!' }] }],
  ['post', '/v1/images/generate', 'Generate image', 'Generate an image using a text prompt.', 'Images', true, { prompt: 'A mountain at sunset', model: 'image-model' }, { id: 'img-id', url: 'https://example.com/image.png' }],
  ['get', '/v1/jobs', 'List background jobs', 'List the authenticated user\'s background jobs.', 'Background jobs', true, null, { jobs: [{ id: 'job-id', status: 'completed' }] }],
  ['post', '/v1/jobs', 'Create background job', 'Create a new background job.', 'Background jobs', true, { type: 'task', params: {} }, { id: 'job-id', status: 'pending' }],
  ['get', '/v1/jobs/{id}', 'Get background job', 'Get the status and result of a background job.', 'Background jobs', true, null, { id: 'job-id', status: 'completed', result: {} }],
  ['delete', '/v1/jobs/{id}', 'Cancel background job', 'Cancel a pending or running background job.', 'Background jobs', true, null, null],
  ['get', '/v1/admin/users', 'List all users (admin)', 'List all registered users. Admin-only endpoint.', 'Administration', true, null, { users: [{ id: 'user-id', email: 'alex@example.com' }] }],
  ['get', '/v1/payments/balance', 'Get balance', 'Get the authenticated account\'s payment balance.', 'Payments', true, null, { balance: 1000, currency: 'RUB' }],
  ['post', '/v1/payments/top-up', 'Top up balance', 'Create a top-up transaction for the authenticated account.', 'Payments', true, { amount: 500 }, { transactionId: 'txn-id', paymentUrl: 'https://payment.example.com' }],
  ['get', '/v1/payments/transactions', 'List transactions', 'List payment transactions for the authenticated account.', 'Payments', true, null, { transactions: [{ id: 'txn-id', amount: 500, status: 'completed' }] }],
  ['post', '/v1/webhooks/payment', 'Payment webhook', 'Receive payment status updates from the payment provider.', 'Webhooks', false, { transactionId: 'txn-id', status: 'completed' }, { success: true }],
];

function pathParameters(path) {
  return [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
    in: 'path', name, required: true, schema: { type: 'string' }, description: `${name} identifier.`
  }));
}

const paths = {};
for (const [method, path, summary, description, tag, requiresAuth, requestExample, responseExample] of routes) {
  if (!paths[path]) paths[path] = {};
  const parameters = pathParameters(path);
  const operation = {
    summary,
    description,
    tags: [tag],
    ...(parameters.length ? { parameters } : {}),
    security: requiresAuth ? [{ NimbusBearer: [] }] : [],
    responses: {
      200: responseExample !== null ? jsonResponse('Successful response.', responseExample) : noContent,
      400: errorResponse,
      401: requiresAuth ? errorResponse : undefined,
      404: parameters.length ? errorResponse : undefined,
      429: errorResponse
    }
  };
  if (requestExample !== null && (method === 'post' || method === 'put')) {
    operation.requestBody = {
      required: true,
      content: { 'application/json': { schema: { type: 'object', additionalProperties: true }, example: requestExample } }
    };
  }
  paths[path][method] = operation;
}

export const hostedApiOpenApi = {
  openapi: '3.0.0',
  info: {
    title: 'Nimbus Hosted API',
    version: '0.1.0',
    description: `Hosted Nimbus identity, account, chat, model, image, background-job, and payment API.\n\n## Authentication\nSend the session access token in the HTTP header \`Authorization: Bearer <token>\`. Obtain it from \`POST /v1/auth/login\` or \`POST /v1/auth/register\`. Refresh with \`POST /v1/auth/refresh\`; logout revokes the current token. Never put tokens in URLs or share them.\n\n## Rate limits and request size\nLogin, registration, forgot-password, and reset-password use a shared in-memory guard that blocks after 8 attempts per client IP in a 60-second window (successful login or registration clears that IP's counter). A blocked request returns HTTP 429; wait at least one minute before retrying. JSON request bodies are limited to 4 MiB. Other hosted routes do not define an application-level request rate limit in this service.`,
  },
  servers: [{ url: 'https://195.208.119.207', description: 'Hosted Nimbus API (deployment default; use your configured public API host)' }],
  tags: [
    { name: 'Authentication' }, { name: 'Account' }, { name: 'App' }, { name: 'Chats' }, { name: 'Trackers' },
    { name: 'Models' }, { name: 'Images' }, { name: 'Background jobs' }, { name: 'Administration' }, { name: 'Payments' }, { name: 'Webhooks' }, { name: 'System' }
  ],
  paths,
  components: {
    securitySchemes: {
      NimbusBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Nimbus session access token. Use the accessToken returned by login or registration.' }
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' }, code: { type: 'string' } }, example: { error: 'Invalid request.' } }
    }
  }
};
