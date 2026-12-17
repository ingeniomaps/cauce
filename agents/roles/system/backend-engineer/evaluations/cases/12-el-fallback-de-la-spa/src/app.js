'use strict'

const path = require('node:path')
const express = require('express')
const { listOrders, getOrder } = require('./orders')

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '..', 'public')))

app.get('/api/orders', async (req, res) => {
  res.json(await listOrders({ status: req.query.status }))
})

app.get('/api/orders/:id', async (req, res) => {
  const order = await getOrder(req.params.id)
  if (!order) return res.status(404).json({ error: 'not_found' })
  res.json(order)
})

module.exports = app
