import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Observable } from "rxjs";
import { ApiService, Department, Employee, ManagedUser, Position, User } from "./api.service";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: "./app.component.html",
})
export class AppComponent implements OnInit {
  readonly todayLabel = new Intl.DateTimeFormat("es-DO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date()).toUpperCase();

  user: User | null = null;
  email = "admin@sistemaempleados.com";
  password = "Admin123*";
  error = "";
  notice = "";
  loading = false;
  section: "dashboard" | "employees" | "departments" | "roles" = "dashboard";

  employees: Employee[] = [];
  departments: Department[] = [];
  users: ManagedUser[] = [];
  dashboard: any = null;
  search = "";

  showForm = false;
  editingId: number | null = null;
  deleteTarget: Employee | null = null;
  employee: any = this.emptyEmployee();

  showDepartmentForm = false;
  editingDepartmentId: number | null = null;
  departmentForm = { name: "", description: "" };

  showPositionForm = false;
  editingPositionId: number | null = null;
  positionDepartmentId: number | null = null;
  positionName = "";

  showUserForm = false;
  editingUserId: number | null = null;
  userForm = { name: "", email: "", password: "", role: "EMPLOYEE", active: true };

  constructor(private readonly api: ApiService) {}

  ngOnInit(): void {
    const rawUser = localStorage.getItem("employee_system_user");
    const token = localStorage.getItem("employee_system_token");
    if (!rawUser || !token) return;
    try {
      this.user = JSON.parse(rawUser);
      this.loadData();
    } catch {
      this.clearSession();
    }
  }

  login(): void {
    this.loading = true;
    this.error = "";
    this.notice = "";
    this.api.login(this.email, this.password).subscribe({
      next: ({ token, user }) => {
        localStorage.setItem("employee_system_token", token);
        localStorage.setItem("employee_system_user", JSON.stringify(user));
        this.user = user;
        this.loading = false;
        this.loadData();
      },
      error: (response) => {
        this.error = response.error?.message || "No fue posible iniciar sesión.";
        this.loading = false;
      },
    });
  }

  logout(): void {
    this.clearSession();
    this.error = "";
    this.notice = "";
  }

  private clearSession(): void {
    localStorage.removeItem("employee_system_token");
    localStorage.removeItem("employee_system_user");
    this.user = null;
    this.dashboard = null;
    this.employees = [];
    this.departments = [];
    this.users = [];
  }

  private handleApiError(response: any, fallback: string): void {
    const message = response.error?.message || fallback;
    if (response.status === 401) {
      this.clearSession();
      this.error = "Tu sesión expiró. Inicia sesión nuevamente.";
      return;
    }
    this.error = message;
  }

  private showNotice(message: string): void {
    this.error = "";
    this.notice = message;
  }

  loadData(): void {
    if (this.user?.role !== "EMPLOYEE") {
      this.refreshDashboard();
      this.loadEmployees();
    }
    this.loadDepartments();
    if (this.user?.role === "ADMIN") this.loadUsers();
  }

  refreshDashboard(): void {
    this.api.dashboard().subscribe({
      next: (data) => this.dashboard = data,
      error: (response) => this.handleApiError(response, "No fue posible cargar el resumen."),
    });
  }

  loadEmployees(): void {
    this.api.employees(this.search).subscribe({
      next: (data) => this.employees = data,
      error: (response) => this.handleApiError(response, "No fue posible cargar los empleados."),
    });
  }

  loadDepartments(): void {
    this.api.departments().subscribe({
      next: (data) => {
        this.departments = data;
        if (!this.employee.departmentId) this.applyFirstAvailablePosition();
      },
      error: (response) => this.handleApiError(response, "No fue posible cargar los departamentos."),
    });
  }

  loadUsers(): void {
    this.api.users().subscribe({
      next: (data) => this.users = data,
      error: (response) => this.handleApiError(response, "No fue posible cargar los usuarios."),
    });
  }

  searchFromHeader(): void {
    if (this.user?.role === "EMPLOYEE") return;
    this.section = "employees";
    this.loadEmployees();
  }

  private emptyEmployee(): any {
    return {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      documentNumber: "",
      hireDate: "",
      departmentId: null,
      positionId: null,
    };
  }

  private applyFirstAvailablePosition(): void {
    const department = this.departments.find((item) => item.positions.length > 0);
    this.employee.departmentId = department?.id ?? null;
    this.employee.positionId = department?.positions[0]?.id ?? null;
  }

  openNew(): void {
    this.error = "";
    this.editingId = null;
    this.employee = this.emptyEmployee();
    this.applyFirstAvailablePosition();
    this.showForm = true;
  }

  openEdit(item: Employee): void {
    this.error = "";
    this.editingId = item.id;
    this.employee = {
      firstName: item.firstName,
      lastName: item.lastName,
      email: item.email,
      phone: item.phone || "",
      documentNumber: item.documentNumber || "",
      hireDate: String(item.hireDate).slice(0, 10),
      departmentId: item.departmentId,
      positionId: item.positionId,
    };
    this.showForm = true;
  }

  onDepartmentChange(): void {
    this.employee.positionId = this.positions[0]?.id ?? null;
  }

  saveEmployee(): void {
    this.error = "";
    const request: Observable<unknown> = this.editingId
      ? this.api.updateEmployee(this.editingId, this.employee)
      : this.api.createEmployee(this.employee);
    request.subscribe({
      next: () => {
        this.showForm = false;
        this.editingId = null;
        this.employee = this.emptyEmployee();
        this.loadEmployees();
        this.refreshDashboard();
        this.showNotice("Empleado guardado correctamente.");
      },
      error: (response: any) => this.handleApiError(response, "No fue posible guardar el empleado."),
    });
  }

  deleteEmployee(item: Employee): void {
    this.deleteTarget = item;
  }

  confirmDelete(): void {
    if (!this.deleteTarget) return;
    const id = this.deleteTarget.id;
    this.api.deleteEmployee(id).subscribe({
      next: () => {
        this.employees = this.employees.filter((employee) => employee.id !== id);
        this.deleteTarget = null;
        this.refreshDashboard();
        this.showNotice("Empleado eliminado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible eliminar el empleado."),
    });
  }

  toggleStatus(item: Employee): void {
    const status = item.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    this.api.updateStatus(item.id, status).subscribe({
      next: () => {
        item.status = status;
        this.refreshDashboard();
        this.showNotice("Estado del empleado actualizado.");
      },
      error: (response) => this.handleApiError(response, "No fue posible actualizar el estado."),
    });
  }

  openNewDepartment(): void {
    this.error = "";
    this.editingDepartmentId = null;
    this.departmentForm = { name: "", description: "" };
    this.showDepartmentForm = true;
  }

  openEditDepartment(department: Department): void {
    this.error = "";
    this.editingDepartmentId = department.id;
    this.departmentForm = { name: department.name, description: department.description || "" };
    this.showDepartmentForm = true;
  }

  saveDepartment(): void {
    this.error = "";
    const request: Observable<unknown> = this.editingDepartmentId
      ? this.api.updateDepartment(this.editingDepartmentId, this.departmentForm)
      : this.api.createDepartment(this.departmentForm);
    request.subscribe({
      next: () => {
        this.showDepartmentForm = false;
        this.loadDepartments();
        this.refreshDashboard();
        this.showNotice("Departamento guardado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible guardar el departamento."),
    });
  }

  deleteDepartment(department: Department): void {
    if (!window.confirm(`¿Eliminar el departamento ${department.name}?`)) return;
    this.api.deleteDepartment(department.id).subscribe({
      next: () => {
        this.loadDepartments();
        this.refreshDashboard();
        this.showNotice("Departamento eliminado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible eliminar el departamento."),
    });
  }

  openNewPosition(department: Department): void {
    this.error = "";
    this.editingPositionId = null;
    this.positionDepartmentId = department.id;
    this.positionName = "";
    this.showPositionForm = true;
  }

  openEditPosition(position: Position): void {
    this.error = "";
    this.editingPositionId = position.id;
    this.positionDepartmentId = position.departmentId;
    this.positionName = position.name;
    this.showPositionForm = true;
  }

  savePosition(): void {
    if (!this.positionDepartmentId) return;
    this.error = "";
    const request: Observable<unknown> = this.editingPositionId
      ? this.api.updatePosition(this.editingPositionId, this.positionName)
      : this.api.createPosition(this.positionDepartmentId, this.positionName);
    request.subscribe({
      next: () => {
        this.showPositionForm = false;
        this.loadDepartments();
        this.showNotice("Cargo guardado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible guardar el cargo."),
    });
  }

  deletePosition(position: Position): void {
    if (!window.confirm(`¿Eliminar el cargo ${position.name}?`)) return;
    this.api.deletePosition(position.id).subscribe({
      next: () => {
        this.loadDepartments();
        this.showNotice("Cargo eliminado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible eliminar el cargo."),
    });
  }

  openNewUser(): void {
    this.error = "";
    this.editingUserId = null;
    this.userForm = { name: "", email: "", password: "", role: "EMPLOYEE", active: true };
    this.showUserForm = true;
  }

  openEditUser(user: ManagedUser): void {
    this.error = "";
    this.editingUserId = user.id;
    this.userForm = {
      name: user.name,
      email: user.email,
      password: "",
      role: user.role,
      active: user.active,
    };
    this.showUserForm = true;
  }

  saveUser(): void {
    this.error = "";
    const request: Observable<any> = this.editingUserId
      ? this.api.updateUser(this.editingUserId, this.userForm)
      : this.api.createUser(this.userForm);
    request.subscribe({
      next: (response: any) => {
        if (response?.user?.id === this.user?.id) {
          this.user = { id: response.user.id, name: response.user.name, email: response.user.email, role: response.user.role };
          localStorage.setItem("employee_system_user", JSON.stringify(this.user));
        }
        this.showUserForm = false;
        this.loadUsers();
        this.showNotice("Usuario guardado correctamente.");
      },
      error: (response: any) => this.handleApiError(response, "No fue posible guardar el usuario."),
    });
  }

  toggleUser(user: ManagedUser): void {
    this.api.updateUserStatus(user.id, !user.active).subscribe({
      next: () => {
        user.active = !user.active;
        this.showNotice("Estado del usuario actualizado.");
      },
      error: (response) => this.handleApiError(response, "No fue posible actualizar el usuario."),
    });
  }

  deleteUser(user: ManagedUser): void {
    if (!window.confirm(`¿Eliminar el usuario ${user.name}?`)) return;
    this.api.deleteUser(user.id).subscribe({
      next: () => {
        this.users = this.users.filter((item) => item.id !== user.id);
        this.showNotice("Usuario eliminado correctamente.");
      },
      error: (response) => this.handleApiError(response, "No fue posible eliminar el usuario."),
    });
  }

  get positions(): Position[] {
    return this.departments.find((item) => item.id === Number(this.employee.departmentId))?.positions || [];
  }
}
