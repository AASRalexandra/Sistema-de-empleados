import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET || "sistema-empleados-json-local";
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || "8h";
const dataFile = join(dirname(fileURLToPath(import.meta.url)), "../data/db.json");
const validRoles = ["ADMIN", "HR", "EMPLOYEE"];

app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:4200" }));
app.use(express.json({ limit: "100kb" }));

async function readDb() {
  return JSON.parse(await readFile(dataFile, "utf8"));
}

async function saveDb(db) {
  await mkdir(dirname(dataFile), { recursive: true });
  await writeFile(dataFile, JSON.stringify(db, null, 2), "utf8");
}

function nextId(items) {
  return Math.max(0, ...items.map((item) => Number(item.id) || 0)) + 1;
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, passwordHash) {
  const [salt, storedHex] = String(passwordHash || "").split(":");
  if (!salt || !storedHex) return false;
  try {
    const stored = Buffer.from(storedHex, "hex");
    const candidate = scryptSync(password, salt, stored.length);
    return stored.length === candidate.length && timingSafeEqual(stored, candidate);
  } catch {
    return false;
  }
}

async function migrateLegacyPasswords() {
  const db = await readDb();
  let changed = false;
  for (const user of db.users) {
    if (user.password && !user.passwordHash) {
      user.passwordHash = hashPassword(String(user.password));
      delete user.password;
      changed = true;
    }
  }
  if (changed) await saveDb(db);
}

function auth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ message: "Debes iniciar sesión." });
  try {
    req.user = jwt.verify(token, jwtSecret);
    next();
  } catch {
    return res.status(401).json({ message: "La sesión no es válida o expiró." });
  }
}

function allow(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ message: "No tienes permisos para realizar esta acción." });
}

function cleanEmployee(body) {
  return {
    firstName: String(body.firstName || "").trim(),
    lastName: String(body.lastName || "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    phone: String(body.phone || "").trim(),
    documentNumber: String(body.documentNumber || "").trim(),
    hireDate: String(body.hireDate || ""),
    departmentId: Number(body.departmentId),
    positionId: Number(body.positionId),
  };
}

function validateEmployee(employee, db) {
  if (!employee.firstName || !employee.lastName || !employee.email || !employee.hireDate)
    return "Nombre, apellido, correo y fecha de ingreso son obligatorios.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employee.email)) return "El correo no es válido.";
  const department = db.departments.find((item) => item.id === employee.departmentId);
  if (!department) return "El departamento seleccionado no existe.";
  const position = db.positions.find((item) => item.id === employee.positionId);
  if (!position || position.departmentId !== department.id)
    return "El cargo seleccionado no pertenece al departamento.";
  return null;
}

function expanded(employee, db) {
  return {
    ...employee,
    name: `${employee.firstName} ${employee.lastName}`,
    department: db.departments.find((item) => item.id === employee.departmentId)?.name || "Sin departamento",
    position: db.positions.find((item) => item.id === employee.positionId)?.name || "Sin cargo",
  };
}

function cleanDepartment(body) {
  return {
    name: String(body.name || "").trim(),
    description: String(body.description || "").trim(),
  };
}

function cleanUser(body) {
  return {
    name: String(body.name || "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    role: String(body.role || "").trim().toUpperCase(),
    active: body.active !== false,
  };
}

function validateUser(user, password, requirePassword) {
  if (!user.name || !user.email || !user.role) return "Nombre, correo y rol son obligatorios.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) return "El correo no es válido.";
  if (!validRoles.includes(user.role)) return "El rol seleccionado no es válido.";
  if (requirePassword && !password) return "La contraseña es obligatoria.";
  if (password && password.length < 8) return "La contraseña debe tener al menos 8 caracteres.";
  return null;
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active };
}

function isLastActiveAdmin(db, user) {
  return user.role === "ADMIN" && user.active && db.users.filter((item) => item.role === "ADMIN" && item.active).length === 1;
}

app.get("/api/health", (_req, res) => res.json({ status: "ok", database: "JSON" }));

app.post("/api/auth/login", async (req, res) => {
  const db = await readDb();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = db.users.find((item) => item.email === email && item.active);
  if (!user || !verifyPassword(password, user.passwordHash))
    return res.status(401).json({ message: "Correo o contraseña incorrectos." });
  const payload = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.json({ token: jwt.sign(payload, jwtSecret, { expiresIn: jwtExpiresIn }), user: payload });
});

app.get("/api/dashboard", auth, allow("ADMIN", "HR"), async (_req, res) => {
  const db = await readDb();
  const now = new Date();
  const totals = {
    total: db.employees.length,
    active: db.employees.filter((item) => item.status === "ACTIVE").length,
    newThisMonth: db.employees.filter((item) => {
      const date = new Date(item.hireDate);
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    }).length,
  };
  const departments = db.departments.map((department) => ({
    id: department.id,
    name: department.name,
    employeeCount: db.employees.filter((item) => item.departmentId === department.id).length,
  })).sort((a, b) => b.employeeCount - a.employeeCount);
  const recent = [...db.employees].sort((a, b) => b.id - a.id).slice(0, 5).map((item) => expanded(item, db));
  res.json({ totals, departments, recent });
});

app.get("/api/employees", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const search = String(req.query.search || "").trim().toLowerCase();
  res.json([...db.employees].sort((a, b) => b.id - a.id).map((item) => expanded(item, db)).filter((item) =>
    `${item.name} ${item.email} ${item.department} ${item.position}`.toLowerCase().includes(search)));
});

app.post("/api/employees", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const employee = cleanEmployee(req.body);
  const error = validateEmployee(employee, db);
  if (error) return res.status(400).json({ message: error });
  if (db.employees.some((item) => item.email === employee.email))
    return res.status(409).json({ message: "Ya existe un empleado con ese correo." });
  if (employee.documentNumber && db.employees.some((item) => item.documentNumber === employee.documentNumber))
    return res.status(409).json({ message: "Ya existe un empleado con esa cédula." });
  const created = { id: nextId(db.employees), ...employee, status: "ACTIVE" };
  db.employees.push(created);
  await saveDb(db);
  res.status(201).json(expanded(created, db));
});

app.put("/api/employees/:id", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const index = db.employees.findIndex((item) => item.id === id);
  if (index < 0) return res.status(404).json({ message: "Empleado no encontrado." });
  const employee = cleanEmployee(req.body);
  const error = validateEmployee(employee, db);
  if (error) return res.status(400).json({ message: error });
  if (db.employees.some((item) => item.id !== id && item.email === employee.email))
    return res.status(409).json({ message: "Ya existe otro empleado con ese correo." });
  if (employee.documentNumber && db.employees.some((item) => item.id !== id && item.documentNumber === employee.documentNumber))
    return res.status(409).json({ message: "Ya existe otro empleado con esa cédula." });
  db.employees[index] = { ...db.employees[index], ...employee };
  await saveDb(db);
  res.json({ message: "Empleado actualizado." });
});

app.patch("/api/employees/:id/status", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const employee = db.employees.find((item) => item.id === Number(req.params.id));
  if (!employee) return res.status(404).json({ message: "Empleado no encontrado." });
  if (!["ACTIVE", "INACTIVE"].includes(req.body.status))
    return res.status(400).json({ message: "Estado no válido." });
  employee.status = req.body.status;
  await saveDb(db);
  res.json({ message: "Estado actualizado." });
});

app.delete("/api/employees/:id", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const before = db.employees.length;
  db.employees = db.employees.filter((item) => item.id !== Number(req.params.id));
  if (db.employees.length === before) return res.status(404).json({ message: "Empleado no encontrado." });
  await saveDb(db);
  res.json({ message: "Empleado eliminado." });
});

app.get("/api/departments", auth, async (_req, res) => {
  const db = await readDb();
  res.json(db.departments.map((department) => ({
    ...department,
    employeeCount: db.employees.filter((item) => item.departmentId === department.id).length,
    positions: db.positions.filter((item) => item.departmentId === department.id),
  })));
});

app.post("/api/departments", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const department = cleanDepartment(req.body);
  if (!department.name) return res.status(400).json({ message: "El nombre del departamento es obligatorio." });
  if (db.departments.some((item) => item.name.toLowerCase() === department.name.toLowerCase()))
    return res.status(409).json({ message: "Ya existe un departamento con ese nombre." });
  const created = { id: nextId(db.departments), ...department };
  db.departments.push(created);
  await saveDb(db);
  res.status(201).json({ ...created, employeeCount: 0, positions: [] });
});

app.put("/api/departments/:id", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const department = db.departments.find((item) => item.id === id);
  if (!department) return res.status(404).json({ message: "Departamento no encontrado." });
  const changes = cleanDepartment(req.body);
  if (!changes.name) return res.status(400).json({ message: "El nombre del departamento es obligatorio." });
  if (db.departments.some((item) => item.id !== id && item.name.toLowerCase() === changes.name.toLowerCase()))
    return res.status(409).json({ message: "Ya existe otro departamento con ese nombre." });
  Object.assign(department, changes);
  await saveDb(db);
  res.json({ message: "Departamento actualizado." });
});

app.delete("/api/departments/:id", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const department = db.departments.find((item) => item.id === id);
  if (!department) return res.status(404).json({ message: "Departamento no encontrado." });
  if (db.employees.some((item) => item.departmentId === id) || db.positions.some((item) => item.departmentId === id))
    return res.status(409).json({ message: "No puedes eliminar un departamento que tiene empleados o cargos asociados." });
  db.departments = db.departments.filter((item) => item.id !== id);
  await saveDb(db);
  res.json({ message: "Departamento eliminado." });
});

app.post("/api/departments/:departmentId/positions", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const departmentId = Number(req.params.departmentId);
  if (!db.departments.some((item) => item.id === departmentId))
    return res.status(404).json({ message: "Departamento no encontrado." });
  const name = String(req.body.name || "").trim();
  if (!name) return res.status(400).json({ message: "El nombre del cargo es obligatorio." });
  if (db.positions.some((item) => item.departmentId === departmentId && item.name.toLowerCase() === name.toLowerCase()))
    return res.status(409).json({ message: "Ese cargo ya existe en el departamento." });
  const created = { id: nextId(db.positions), departmentId, name };
  db.positions.push(created);
  await saveDb(db);
  res.status(201).json(created);
});

app.put("/api/positions/:id", auth, allow("ADMIN", "HR"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const position = db.positions.find((item) => item.id === id);
  if (!position) return res.status(404).json({ message: "Cargo no encontrado." });
  const name = String(req.body.name || "").trim();
  if (!name) return res.status(400).json({ message: "El nombre del cargo es obligatorio." });
  if (db.positions.some((item) => item.id !== id && item.departmentId === position.departmentId && item.name.toLowerCase() === name.toLowerCase()))
    return res.status(409).json({ message: "Ese cargo ya existe en el departamento." });
  position.name = name;
  await saveDb(db);
  res.json({ message: "Cargo actualizado." });
});

app.delete("/api/positions/:id", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  if (!db.positions.some((item) => item.id === id)) return res.status(404).json({ message: "Cargo no encontrado." });
  if (db.employees.some((item) => item.positionId === id))
    return res.status(409).json({ message: "No puedes eliminar un cargo asignado a empleados." });
  db.positions = db.positions.filter((item) => item.id !== id);
  await saveDb(db);
  res.json({ message: "Cargo eliminado." });
});

app.get("/api/users", auth, allow("ADMIN"), async (_req, res) => {
  const db = await readDb();
  res.json([...db.users].sort((a, b) => b.id - a.id).map(publicUser));
});

app.post("/api/users", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const user = cleanUser(req.body);
  const password = String(req.body.password || "");
  const error = validateUser(user, password, true);
  if (error) return res.status(400).json({ message: error });
  if (db.users.some((item) => item.email === user.email))
    return res.status(409).json({ message: "Ya existe un usuario con ese correo." });
  const created = { id: nextId(db.users), ...user, passwordHash: hashPassword(password) };
  db.users.push(created);
  await saveDb(db);
  res.status(201).json(publicUser(created));
});

app.put("/api/users/:id", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const current = db.users.find((item) => item.id === id);
  if (!current) return res.status(404).json({ message: "Usuario no encontrado." });
  const changes = cleanUser(req.body);
  const password = String(req.body.password || "");
  const error = validateUser(changes, password, false);
  if (error) return res.status(400).json({ message: error });
  if (db.users.some((item) => item.id !== id && item.email === changes.email))
    return res.status(409).json({ message: "Ya existe otro usuario con ese correo." });
  if (id === req.user.id && (changes.role !== "ADMIN" || !changes.active))
    return res.status(400).json({ message: "No puedes quitarte tu propio acceso de administrador." });
  if (isLastActiveAdmin(db, current) && (changes.role !== "ADMIN" || !changes.active))
    return res.status(409).json({ message: "Debe existir al menos un administrador activo." });
  Object.assign(current, changes);
  if (password) current.passwordHash = hashPassword(password);
  await saveDb(db);
  res.json({ message: "Usuario actualizado.", user: publicUser(current) });
});

app.patch("/api/users/:id/status", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const user = db.users.find((item) => item.id === id);
  if (!user) return res.status(404).json({ message: "Usuario no encontrado." });
  if (typeof req.body.active !== "boolean") return res.status(400).json({ message: "Estado no válido." });
  if (id === req.user.id && !req.body.active)
    return res.status(400).json({ message: "No puedes desactivar tu propia cuenta." });
  if (!req.body.active && isLastActiveAdmin(db, user))
    return res.status(409).json({ message: "Debe existir al menos un administrador activo." });
  user.active = req.body.active;
  await saveDb(db);
  res.json({ message: "Estado del usuario actualizado." });
});

app.delete("/api/users/:id", auth, allow("ADMIN"), async (req, res) => {
  const db = await readDb();
  const id = Number(req.params.id);
  const user = db.users.find((item) => item.id === id);
  if (!user) return res.status(404).json({ message: "Usuario no encontrado." });
  if (id === req.user.id) return res.status(400).json({ message: "No puedes eliminar tu propia cuenta." });
  if (isLastActiveAdmin(db, user))
    return res.status(409).json({ message: "Debe existir al menos un administrador activo." });
  db.users = db.users.filter((item) => item.id !== id);
  await saveDb(db);
  res.json({ message: "Usuario eliminado." });
});

app.get("/api/profile", auth, (req, res) => res.json(req.user));

app.use((_req, res) => res.status(404).json({ message: "Ruta no encontrada." }));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: "Ocurrió un error interno." });
});

await migrateLegacyPasswords();
app.listen(port, () => console.log(`API lista en http://localhost:${port} · Base de datos JSON activa`));
