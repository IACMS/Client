export type ApiLanguage = "curl" | "js" | "python";

export interface ApiParameter {
  name: string;
  type: string;
  required?: boolean;
  description: string;
}

export interface ApiEndpoint {
  id: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  title: string;
  description: string;
  parameters?: ApiParameter[];
  bodyParams?: ApiParameter[];
  snippets: Record<ApiLanguage, string>;
  response: any;
}

export interface ApiSection {
  id: string;
  title: string;
  description?: string;
  endpoints: ApiEndpoint[];
}

export const apiDocs: ApiSection[] = [
  {
    id: "authentication",
    title: "Authentication",
    description:
      "IACMS has no accounts of its own: every call carries an access token from IAM (the identity provider) for the IACMS API, as `Authorization: Bearer <token>`. People get it by signing in to the IACMS web app (OpenID Connect). Partner systems use the machine client or API key their agency creates in IAM's console. The token names the agency (`org_id`) and what the caller may do (`permissions`, `scope`).",
    endpoints: [
      {
        id: "iam-client-credentials",
        method: "POST",
        path: "{IAM}/oauth/token",
        title: "Get a machine access token (IAM)",
        description:
          "Client credentials grant at IAM's token endpoint (see IAM's discovery document). `resource` is the IACMS API identifier. Tokens are short-lived (minutes): cache one and ask for a new one shortly before it expires.",
        bodyParams: [
          { name: "grant_type", type: "string", required: true, description: "`client_credentials`" },
          { name: "resource", type: "string", required: true, description: "The IACMS API identifier, e.g. https://api.iacms.example.gov" },
          { name: "scope", type: "string", required: false, description: "IACMS API scopes the client was granted, e.g. `cases:read cases:create`" },
        ],
        snippets: {
          curl: `curl -X POST https://id.example.gov/oauth/token \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d resource=https://api.iacms.example.gov \
  -d scope="cases:read cases:create"`,
          js: `const res = await fetch('https://id.example.gov/oauth/token', {
  method: 'POST',
  headers: {
    Authorization: 'Basic ' + btoa(CLIENT_ID + ':' + CLIENT_SECRET),
    'Content-Type': 'application/x-www-form-urlencoded'
  },
  body: new URLSearchParams({
    grant_type: 'client_credentials',
    resource: 'https://api.iacms.example.gov',
    scope: 'cases:read cases:create'
  })
});
const { access_token, expires_in } = await res.json();`,
          python: `import requests

r = requests.post(
    "https://id.example.gov/oauth/token",
    auth=(CLIENT_ID, CLIENT_SECRET),
    data={
        "grant_type": "client_credentials",
        "resource": "https://api.iacms.example.gov",
        "scope": "cases:read cases:create",
    },
)
token = r.json()["access_token"]`,
        },
        response: { access_token: "eyJhbGciOiJSUzI1NiIsInR5cCI6ImF0K2p3dCJ9...", token_type: "Bearer", expires_in: 600, scope: "cases:read cases:create" },
      },
      {
        id: "me",
        method: "GET",
        path: "/api/v1/me",
        title: "Who is calling",
        description: "The caller of the token: person or machine, agency, roles and permissions, plus the IACMS directory data (name, department).",
        snippets: {
          curl: `curl http://localhost:3000/api/v1/me \
  -H "Authorization: Bearer $TOKEN"`,
          js: `const me = await fetch('http://localhost:3000/api/v1/me', {
  headers: { Authorization: 'Bearer ' + token }
}).then((r) => r.json());`,
          python: `me = requests.get("http://localhost:3000/api/v1/me", headers={"Authorization": f"Bearer {token}"}).json()`,
        },
        response: {
          authenticated: true,
          user: { id: "c_partner123", isMachine: true, tenantId: "0190a...", roles: [], permissions: ["cases:read", "cases:create"], scopes: ["cases:read", "cases:create"] },
          permissions: ["cases:read", "cases:create"],
        },
      },
    ],
  },
  {
    id: "webhooks-api",
    title: "Webhooks Management",
    description: "Register webhook endpoints to receive real-time event notifications from the IACMS platform.",
    endpoints: [
      {
        id: "list-webhooks",
        method: "GET",
        path: "/api/v1/webhooks",
        title: "List webhooks",
        description: "Returns all registered webhook endpoints for the authenticated tenant.",
        snippets: {
          curl: `curl http://localhost:3000/api/v1/webhooks \\
  -H "Authorization: Bearer <access_token>"`,
          js: `const response = await fetch('http://localhost:3000/api/v1/webhooks', {
  headers: { 'Authorization': 'Bearer <access_token>' }
});
const data = await response.json();`,
          python: `import requests

response = requests.get(
    "http://localhost:3000/api/v1/webhooks",
    headers={"Authorization": "Bearer <access_token>"}
)
data = response.json()`,
        },
        response: {
          status: "success",
          data: [
            { id: "wh_001", url: "https://example.com/webhooks/iacms", events: ["case.created", "case.updated"], active: true, createdAt: "2026-09-20T10:00:00Z" },
          ],
        },
      },
      {
        id: "create-webhook",
        method: "POST",
        path: "/api/v1/webhooks",
        title: "Create a webhook",
        description: "Registers a new webhook endpoint. IACMS will send HTTP POST requests to this URL whenever the specified events occur.",
        bodyParams: [
          { name: "url", type: "string", required: true, description: "The HTTPS URL to deliver webhook payloads to." },
          { name: "events", type: "string[]", required: true, description: "Array of event types to subscribe to." },
          { name: "secret", type: "string", required: false, description: "A shared secret for signing payloads (HMAC-SHA256)." },
        ],
        snippets: {
          curl: `curl -X POST http://localhost:3000/api/v1/webhooks \\
  -H "Authorization: Bearer <access_token>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://example.com/webhooks/iacms",
    "events": ["case.created", "case.updated", "referral.created"],
    "secret": "whsec_your_signing_secret"
  }'`,
          js: `const response = await fetch('http://localhost:3000/api/v1/webhooks', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer <access_token>',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    url: 'https://example.com/webhooks/iacms',
    events: ['case.created', 'case.updated', 'referral.created'],
    secret: 'whsec_your_signing_secret'
  })
});
const data = await response.json();`,
          python: `import requests

response = requests.post(
    "http://localhost:3000/api/v1/webhooks",
    headers={"Authorization": "Bearer <access_token>"},
    json={
        "url": "https://example.com/webhooks/iacms",
        "events": ["case.created", "case.updated", "referral.created"],
        "secret": "whsec_your_signing_secret"
    }
)
data = response.json()`,
        },
        response: {
          status: "success",
          data: { id: "wh_002", url: "https://example.com/webhooks/iacms", events: ["case.created", "case.updated", "referral.created"], active: true, createdAt: "2026-09-24T12:00:00Z" },
        },
      },
      {
        id: "test-webhook",
        method: "POST",
        path: "/api/v1/webhooks/:id/test",
        title: "Test a webhook",
        description: "Sends a test payload to the webhook URL. Use this to verify your endpoint is correctly receiving and processing events.",
        parameters: [
          { name: "id", type: "string", required: true, description: "The webhook ID to test." },
        ],
        snippets: {
          curl: `curl -X POST http://localhost:3000/api/v1/webhooks/wh_002/test \\
  -H "Authorization: Bearer <access_token>"`,
          js: `const response = await fetch('http://localhost:3000/api/v1/webhooks/wh_002/test', {
  method: 'POST',
  headers: { 'Authorization': 'Bearer <access_token>' }
});
const data = await response.json();`,
          python: `import requests

response = requests.post(
    "http://localhost:3000/api/v1/webhooks/wh_002/test",
    headers={"Authorization": "Bearer <access_token>"}
)
data = response.json()`,
        },
        response: {
          status: "success",
          data: { delivered: true, statusCode: 200, responseTimeMs: 142 },
        },
      },
    ],
  },
];
