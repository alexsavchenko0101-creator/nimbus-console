import swaggerJsdoc from 'swagger-jsdoc';
import { hostedApiOpenApi } from './hosted-api-openapi.mjs';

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

const localSpec = swaggerJsdoc(options);

// The hosted API is deployed separately from server.mjs, so merge its explicit
// contract into the same UI while each hosted operation keeps its own server.
export const swaggerSpec = {
  ...localSpec,
  paths: { ...localSpec.paths, ...hostedApiOpenApi.paths },
  components: {
    ...localSpec.components,
    ...hostedApiOpenApi.components,
    schemas: { ...localSpec.components?.schemas, ...hostedApiOpenApi.components?.schemas },
    securitySchemes: { ...localSpec.components?.securitySchemes, ...hostedApiOpenApi.components?.securitySchemes }
  },
  tags: [...(localSpec.tags || []), ...hostedApiOpenApi.tags]
};
