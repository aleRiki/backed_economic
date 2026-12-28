// Se ejecuta antes de cargar AppModule. ConfigModule no pisa estas variables con
// las de .env; el host y las credenciales de PostgreSQL sí salen de .env.
process.env.POSTGRES_DB = 'economic_test';
process.env.JWT_SECRET = 'secreto-solo-para-tests';
process.env.STRIPE_SECRET_KEY = 'sk_test_solo_para_tests';
process.env.CORS_ORIGINS = 'https://web.example.test';
process.env.TRUST_PROXY_HOPS = '1';
