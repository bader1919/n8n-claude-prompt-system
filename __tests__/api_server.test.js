/**
 * API Server Tests - real ApiServer, only the HTTP call to Claude is stubbed
 */

const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const request = require('supertest');
const axios = require('axios');
const ApiServer = require('../api_server');

const KEY = 'unit-test-key';
const claudeReply = (overrides = {}) => ({
    status: 200,
    data: {
        model: 'claude-haiku-5-5',
        stop_reason: 'end_turn',
        content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'done' }],
        usage: { input_tokens: 1000000, output_tokens: 0 },
        ...overrides
    }
});

describe('API Server', () => {
    let root;
    let server;
    let post;

    const generate = (body) => request(server.app)
        .post('/api/generate')
        .set('x-api-key', KEY)
        .send(body);

    beforeAll(async () => {
        process.env.API_KEYS = KEY;
        process.env.ANTHROPIC_API_KEY = 'sk-ant-unit-test-not-a-real-key';
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'api-'));
        await fs.mkdir(path.join(root, 'templates', 'cat'), { recursive: true });
        await fs.writeFile(path.join(root, 'templates', 'cat', 'hello.txt'), 'Say {{first}} then {{second}}');
        server = new ApiServer({ templates: { templateDir: path.join(root, 'templates'), configDir: root, scanInterval: 0 } });
        await server.templateManager.ready;
    });

    beforeEach(() => {
        post = jest.spyOn(axios, 'post').mockResolvedValue(claudeReply());
    });

    afterEach(() => post.mockRestore());

    afterAll(async () => {
        server.shutdown();
        await fs.rm(root, { recursive: true, force: true });
    });

    const sentPrompt = () => post.mock.calls[0][1].messages[0].content;

    test('generates from a template', async () => {
        const res = await generate({ template: 'cat/hello', variables: { first: 'a', second: 'b' } }).expect(200);

        expect(res.body.result.content).toBe('done');
        expect(res.body.result.cost).toBeCloseTo(0.5, 5);
        expect(sentPrompt()).toBe('Say a then b');
        expect(post.mock.calls[0][1].model).toBe('claude-haiku-5-5');
        expect(post.mock.calls[0][1]).not.toHaveProperty('temperature');
    });

    test('keeps variable values literal', async () => {
        const first = '$& {{second}} <b>setTimeout(</b>';
        await generate({ template: 'cat/hello', variables: { first, second: 'b' } }).expect(200);

        expect(sentPrompt()).toBe(`Say ${first} then b`);
    });

    test('names missing variables', async () => {
        const res = await generate({ template: 'cat/hello', variables: { first: 'a' } }).expect(400);

        expect(res.body.details).toEqual(['Missing variable: second']);
        expect(post).not.toHaveBeenCalled();
    });

    test('treats a refusal as an error', async () => {
        post.mockResolvedValue(claudeReply({ stop_reason: 'refusal', content: [] }));
        const res = await generate({ template: 'cat/hello', variables: { first: 'a', second: 'b' } });

        expect(res.status).toBeGreaterThanOrEqual(400);
    });

    test('requires a valid API key', async () => {
        await request(server.app).get('/api/templates').expect(401);
        await request(server.app).get('/api/templates').set('x-api-key', 'test-api-key').expect(401);
    });

    test('health checks never call Claude', async () => {
        await server.healthMonitor.performHealthChecks();
        await request(server.app).get('/api/health').expect(200);

        expect(post).not.toHaveBeenCalled();
    });

    test.each([undefined, '', ' , '])('refuses to start when API_KEYS is %p', (value) => {
        const saved = process.env.API_KEYS;
        if (value === undefined) delete process.env.API_KEYS;
        else process.env.API_KEYS = value;
        try {
            expect(() => new ApiServer()).toThrow('API_KEYS');
        } finally {
            process.env.API_KEYS = saved;
        }
    });
});
