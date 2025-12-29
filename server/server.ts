import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { toNodeHandler } from 'better-auth/node'
import { auth } from './lib/auth.js'
import userRouter from './routes/userRoutes.js'
import projectRouter from './routes/projectRoutes.js'
import { stripeWebhook } from './controllers/stripeWebhook.js'

const app = express()
const port = 3000
app.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  stripeWebhook
)

app.use(express.json({ limit: '50mb' }))

app.use(cors({
  origin: process.env.TRUSTED_ORIGINS?.split(','),
  credentials: true,
}))
app.use('/api/auth', toNodeHandler(auth))

app.get('/', (req, res) => {
  res.send('server is live')
})

app.use('/api/user', userRouter)
app.use('/api/project', projectRouter)

app.listen(port, () => {
  console.log(`server is running on localhost:${port}`)
})
