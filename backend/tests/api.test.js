const request = require('supertest');
const app = require('../app');

describe('LearnHub API', () => {
  test('health check returns ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('unknown route returns 404', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.statusCode).toBe(404);
  });

  test('creating a course without a token is rejected', async () => {
    const res = await request(app).post('/api/courses').send({ title: 'x', description: 'y' });
    expect(res.statusCode).toBe(401);
  });

  test('admin stats without a token is rejected', async () => {
    const res = await request(app).get('/api/admin/stats');
    expect(res.statusCode).toBe(401);
  });

  test.each([
    ['post', '/api/courses/abc/lessons'],
    ['post', '/api/courses/abc/quiz/questions'],
    ['post', '/api/courses/abc/quiz/submit'],
    ['post', '/api/courses/abc/lessons/xyz/complete'],
    ['get', '/api/courses/abc'],
    ['put', '/api/auth/me'],
    ['get', '/api/auth/me/stats'],
  ])('%s %s requires login', async (method, url) => {
    const res = await request(app)[method](url).send({});
    expect(res.statusCode).toBe(401);
  });
});
