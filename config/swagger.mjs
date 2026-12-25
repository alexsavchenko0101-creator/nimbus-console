import swaggerJsdoc from 'swagger-jsdoc';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Nimbus Console API',
      version: '0.10.0',
      description: 'Professional terminal-console for Claude with SSH support, project management, and MCP extensions',
      contact: {
        name: 'Nimbus Console',
      },
    },
    servers: [
      {
        url: 'http://localhost:4178',
        description: 'Local development server',
      },
    ],
    components: {
      securitySchemes: {
        LocalOrigin: {
          type: 'apiKey',
          in: 'header',
          name: 'Origin',
          description: 'Requests must originate from localhost',
        },
      },
    },
    security: [
      {
        LocalOrigin: [],
      },
    ],
  },
  apis: ['./server.mjs'],
};

export const swaggerSpec = swaggerJsdoc(options);
