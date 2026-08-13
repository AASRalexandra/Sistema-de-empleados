import { Injectable } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Observable } from "rxjs";

export interface User {
  id: number;
  name: string;
  email: string;
  role: "ADMIN" | "HR" | "EMPLOYEE";
}

export interface ManagedUser extends User {
  active: boolean;
}

export interface Employee {
  id: number;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone?: string;
  documentNumber?: string;
  department: string;
  position: string;
  departmentId: number;
  positionId: number;
  hireDate: string;
  status: "ACTIVE" | "INACTIVE";
}

export interface Position {
  id: number;
  departmentId: number;
  name: string;
}

export interface Department {
  id: number;
  name: string;
  description?: string;
  employeeCount: number;
  positions: Position[];
}

@Injectable({ providedIn: "root" })
export class ApiService {
  private readonly baseUrl = "http://localhost:3000/api";

  constructor(private readonly http: HttpClient) {}

  login(email: string, password: string): Observable<{ token: string; user: User }> {
    return this.http.post<{ token: string; user: User }>(`${this.baseUrl}/auth/login`, { email, password });
  }

  dashboard(): Observable<any> {
    return this.http.get(`${this.baseUrl}/dashboard`);
  }

  employees(search = ""): Observable<Employee[]> {
    return this.http.get<Employee[]>(`${this.baseUrl}/employees`, { params: { search } });
  }

  createEmployee(employee: Partial<Employee>): Observable<Employee> {
    return this.http.post<Employee>(`${this.baseUrl}/employees`, employee);
  }

  updateEmployee(id: number, employee: Partial<Employee>): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${this.baseUrl}/employees/${id}`, employee);
  }

  deleteEmployee(id: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.baseUrl}/employees/${id}`);
  }

  updateStatus(id: number, status: "ACTIVE" | "INACTIVE"): Observable<{ message: string }> {
    return this.http.patch<{ message: string }>(`${this.baseUrl}/employees/${id}/status`, { status });
  }

  departments(): Observable<Department[]> {
    return this.http.get<Department[]>(`${this.baseUrl}/departments`);
  }

  createDepartment(department: { name: string; description: string }): Observable<Department> {
    return this.http.post<Department>(`${this.baseUrl}/departments`, department);
  }

  updateDepartment(id: number, department: { name: string; description: string }): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${this.baseUrl}/departments/${id}`, department);
  }

  deleteDepartment(id: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.baseUrl}/departments/${id}`);
  }

  createPosition(departmentId: number, name: string): Observable<Position> {
    return this.http.post<Position>(`${this.baseUrl}/departments/${departmentId}/positions`, { name });
  }

  updatePosition(id: number, name: string): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${this.baseUrl}/positions/${id}`, { name });
  }

  deletePosition(id: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.baseUrl}/positions/${id}`);
  }

  users(): Observable<ManagedUser[]> {
    return this.http.get<ManagedUser[]>(`${this.baseUrl}/users`);
  }

  createUser(user: { name: string; email: string; password: string; role: string; active: boolean }): Observable<ManagedUser> {
    return this.http.post<ManagedUser>(`${this.baseUrl}/users`, user);
  }

  updateUser(id: number, user: { name: string; email: string; password?: string; role: string; active: boolean }): Observable<{ message: string; user: ManagedUser }> {
    return this.http.put<{ message: string; user: ManagedUser }>(`${this.baseUrl}/users/${id}`, user);
  }

  updateUserStatus(id: number, active: boolean): Observable<{ message: string }> {
    return this.http.patch<{ message: string }>(`${this.baseUrl}/users/${id}/status`, { active });
  }

  deleteUser(id: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.baseUrl}/users/${id}`);
  }
}

