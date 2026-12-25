import { RequestHandler } from 'express';
import { loginSchema, registerSchema } from './auth.schema';
import * as authService from './auth.service';

export const register: RequestHandler = async (req, res) => {
  const user = await authService.register(registerSchema.parse(req.body));
  res.status(201).json({ success: true, data: user });
};

export const login: RequestHandler = async (req, res) => {
  const result = await authService.login(loginSchema.parse(req.body));
  res.json({ success: true, data: result });
};
