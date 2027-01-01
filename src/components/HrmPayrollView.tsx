import React, { useEffect, useState } from 'react';
import { Check, Download, Pencil, Play, Plus, Square, Trash2, X } from 'lucide-react';
import type { HrmAttendance, HrmEmployee, HrmTask, Organization, TaskStatus } from '../lib/types';
import { createDocInOrg, deleteDocInOrg, getTodayPtClient, updateDocInOrg } from '../lib/workspaceData';
import { buildCsv } from '../lib/csv';

interface Props {
  org: Organization;
  employees: HrmEmployee[];
  attendance: HrmAttendance[];
  tasks: HrmTask[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function HrmPayrollView({ org, employees, attendance, tasks, onNotify }: Props) {
  const [empName, setEmpName] = useState('');
  const [empRole, setEmpRole] = useState('');
  const [empRate, setEmpRate] = useState('55');
  const [shiftEmpId, setShiftEmpId] = useState('');
  const [shiftHours, setShiftHours] = useState('8');

  const [taskTitle, setTaskTitle] = useState('');
  const [taskPlatform, setTaskPlatform] = useState('Instagram');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskDue, setTaskDue] = useState(getTodayPtClient());
  const [taskFilter, setTaskFilter] = useState<'all' | TaskStatus>('all');

  // Live Clock-In / Clock-Out Timer
  const [clockEmpId, setClockEmpId] = useState('');
  const [clockInAt, setClockInAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Inline Employee Edit
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpRole, setEditEmpRole] = useState('');
  const [editEmpRate, setEditEmpRate] = useState('');

  useEffect(() => {
    if (!clockInAt) {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - clockInAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [clockInAt]);

  const totalPayrollUsd = employees.reduce((total, emp) => {
    const hours = attendance
      .filter((a) => a.employeeId === emp.id)
      .reduce((sum, a) => sum + Math.max(0, (a.clockOutMs - a.clockInMs) / 3600000), 0);
    return total + hours * (emp.hourlyRateCents / 100);
  }, 0);

  const filteredTasks = taskFilter === 'all' ? tasks : tasks.filter((t) => t.status === taskFilter);

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!empName.trim() || !empRole.trim()) {
      onNotify('Enter employee name and role title.', 'err');
      return;
    }
    const rateNum = Number(empRate || 0);
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 50000) {
      onNotify('Enter a valid hourly rate between $0 and $50,000.', 'err');
      return;
    }
    try {
      await createDocInOrg(
        org.id,
        'hrmEmployees',
        'emp',
        {
          fullName: empName.trim().slice(0, 120),
          roleTitle: empRole.trim().slice(0, 120),
          hourlyRateCents: Math.min(5000000, Math.max(0, Math.round(rateNum * 100))),
          active: true,
        },
        ['createdAt'],
      );
      setEmpName('');
      setEmpRole('');
      onNotify('Employee added to HRM directory.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add employee.', 'err');
    }
  }

  async function handleToggleEmployee(emp: HrmEmployee) {
    try {
      await updateDocInOrg(org.id, 'hrmEmployees', emp.id, { active: !emp.active }, false);
      onNotify(`${emp.fullName} marked ${emp.active ? 'inactive' : 'active'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update employee.', 'err');
    }
  }

  async function handleDeleteEmployee(emp: HrmEmployee) {
    try {
      await deleteDocInOrg(org.id, 'hrmEmployees', emp.id);
      onNotify(`Removed ${emp.fullName} from directory.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete employee.', 'err');
    }
  }

  function startEditEmployee(emp: HrmEmployee) {
    setEditingEmpId(emp.id);
    setEditEmpName(emp.fullName);
    setEditEmpRole(emp.roleTitle);
    setEditEmpRate((emp.hourlyRateCents / 100).toFixed(2));
  }

  async function saveEditEmployee(empId: string) {
    const rateNum = Number(editEmpRate);
    if (!editEmpName.trim() || !editEmpRole.trim() || !Number.isFinite(rateNum) || rateNum < 0 || rateNum > 50000) {
      onNotify('Provide valid name, role, and rate between $0 and $50,000.', 'err');
      return;
    }
    try {
      await updateDocInOrg(
        org.id,
        'hrmEmployees',
        empId,
        {
          fullName: editEmpName.trim().slice(0, 120),
          roleTitle: editEmpRole.trim().slice(0, 120),
          hourlyRateCents: Math.min(5000000, Math.round(rateNum * 100)),
        },
        false,
      );
      setEditingEmpId(null);
      onNotify('Employee details updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update employee.', 'err');
    }
  }

  async function handleClockStop() {
    if (!clockInAt) return;
    const emp = employees.find((e) => e.id === clockEmpId) || employees[0];
    if (!emp) {
      setClockInAt(null);
      return;
    }
    const endMs = Math.max(clockInAt + 60_000, Date.now());
    try {
      await createDocInOrg(
        org.id,
        'hrmAttendance',
        'att',
        {
          employeeId: emp.id,
          employeeName: emp.fullName,
          clockInMs: clockInAt,
          clockOutMs: endMs,
          dateLabel: getTodayPtClient(),
        },
        ['createdAt'],
      );
      const mins = Math.round((endMs - clockInAt) / 60_000);
      setClockInAt(null);
      onNotify(`Saved ${mins}m tracked shift for ${emp.fullName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save clocked shift.', 'err');
    }
  }

  const formatTimer = (sec: number) => {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  async function handleLogShift(e: React.FormEvent) {
    e.preventDefault();
    const targetEmp = employees.find((em) => em.id === shiftEmpId) || employees[0];
    if (!targetEmp) {
      onNotify('Add an employee before logging attendance.', 'err');
      return;
    }
    const rawHours = Number(shiftHours);
    const hours = Number.isFinite(rawHours) ? Math.min(24, Math.max(0.5, rawHours)) : 8;
    const endMs = Date.now();
    const startMs = endMs - Math.round(hours * 3600000);
    try {
      await createDocInOrg(
        org.id,
        'hrmAttendance',
        'att',
        {
          employeeId: targetEmp.id,
          employeeName: targetEmp.fullName,
          clockInMs: startMs,
          clockOutMs: endMs,
          dateLabel: getTodayPtClient(),
        },
        ['createdAt'],
      );
      onNotify(`Logged ${hours}h shift for ${targetEmp.fullName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to log shift.', 'err');
    }
  }

  async function handleDeleteShift(shiftId: string) {
    try {
      await deleteDocInOrg(org.id, 'hrmAttendance', shiftId);
      onNotify('Attendance shift removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete shift.', 'err');
    }
  }

  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) {
      onNotify('Enter a task title.', 'err');
      return;
    }
    try {
      await createDocInOrg(
        org.id,
        'hrmTasks',
        'tsk',
        {
          employeeName: (taskAssignee || employees[0]?.fullName || 'Unassigned').slice(0, 120),
          platformLabel: taskPlatform,
          title: taskTitle.trim().slice(0, 200),
          status: 'todo',
          dueDate: taskDue || getTodayPtClient(),
        },
        ['createdAt'],
      );
      setTaskTitle('');
      onNotify('Task assigned.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add task.', 'err');
    }
  }

  async function handleDeleteTask(taskId: string) {
    try {
      await deleteDocInOrg(org.id, 'hrmTasks', taskId);
      onNotify('Task removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete task.', 'err');
    }
  }

  function handleExportPayrollCsv() {
    const csv = buildCsv([
      ['Employee', 'Role', 'Status', 'Hourly Rate (USD)', 'Hours Logged', 'Gross Pay (USD)'],
      ...employees.map((emp) => {
        const hours = attendance
          .filter((a) => a.employeeId === emp.id)
          .reduce((sum, a) => sum + Math.max(0, (a.clockOutMs - a.clockInMs) / 3600000), 0);
        const rate = emp.hourlyRateCents / 100;
        const gross = hours * rate;
        return [
          emp.fullName,
          emp.roleTitle,
          emp.active ? 'active' : 'inactive',
          rate.toFixed(2),
          hours.toFixed(2),
          gross.toFixed(2),
        ];
      }),
    ]);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clearline-payroll-${getTodayPtClient()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Payroll CSV exported.');
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            No platform API dependency · {employees.length} staff · {attendance.length} shifts · Est. payroll $
            {totalPayrollUsd.toFixed(2)}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">HRM & Payroll</h1>
        </div>
        <button
          type="button"
          onClick={handleExportPayrollCsv}
          disabled={employees.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Export Payroll CSV
        </button>
      </div>

      {/* Staff Directory + Quick Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={(e) => void handleAddEmployee(e)} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Add Agency Staff</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Full name"
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <input
              type="text"
              placeholder="Role title"
              value={empRole}
              onChange={(e) => setEmpRole(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <input
              type="number"
              min={0}
              step="0.01"
              placeholder="$/hr"
              value={empRate}
              onChange={(e) => setEmpRate(e.target.value)}
              className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        </form>

        <form onSubmit={(e) => void handleLogShift(e)} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Log Attendance Shift</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={shiftEmpId || employees[0]?.id || ''}
              onChange={(e) => setShiftEmpId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
            >
              {employees.length === 0 ? (
                <option value="">Add employee first</option>
              ) : (
                employees.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.fullName}
                  </option>
                ))
              )}
            </select>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="24"
              value={shiftHours}
              onChange={(e) => setShiftHours(e.target.value)}
              className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Plus className="w-4 h-4" />
            Record Shift (clockOut &gt; clockIn)
          </button>
        </form>
      </div>

      {/* Live Shift Clock-In / Clock-Out Timer */}
      {employees.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-sm font-semibold text-slate-900">Live Shift Clock</span>
            <select
              value={clockEmpId || employees[0]?.id || ''}
              disabled={clockInAt !== null}
              onChange={(e) => setClockEmpId(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-100"
            >
              {employees.map((em) => (
                <option key={em.id} value={em.id}>
                  {em.fullName}
                </option>
              ))}
            </select>
            <span className="text-lg font-mono tabular-nums font-semibold text-slate-900">
              {formatTimer(elapsedSec)}
            </span>
          </div>
          {clockInAt === null ? (
            <button
              type="button"
              onClick={() => setClockInAt(Date.now())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Clock In
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleClockStop()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Clock Out & Save
            </button>
          )}
        </section>
      )}

      {/* Payroll Summary Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Payroll Summary & Directory</h2>
        </div>
        {employees.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No employees recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Employee</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Rate</th>
                  <th className="py-2.5 px-4 text-right">Hours</th>
                  <th className="py-2.5 px-4 text-right">Est. Pay</th>
                  <th className="py-2.5 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {employees.map((emp) => {
                  const hours = attendance
                    .filter((a) => a.employeeId === emp.id)
                    .reduce((sum, a) => sum + Math.max(0, (a.clockOutMs - a.clockInMs) / 3600000), 0);
                  const rate = emp.hourlyRateCents / 100;
                  const isEditing = editingEmpId === emp.id;
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editEmpName}
                            onChange={(e) => setEditEmpName(e.target.value)}
                            className="px-2 py-1 text-xs border border-slate-300 rounded w-36"
                          />
                        ) : (
                          emp.fullName
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editEmpRole}
                            onChange={(e) => setEditEmpRole(e.target.value)}
                            className="px-2 py-1 text-xs border border-slate-300 rounded w-36"
                          />
                        ) : (
                          emp.roleTitle
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => void handleToggleEmployee(emp)}
                          className={`text-xs font-semibold uppercase ${
                            emp.active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {emp.active ? 'active' : 'inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={editEmpRate}
                            onChange={(e) => setEditEmpRate(e.target.value)}
                            className="px-2 py-1 text-xs font-mono border border-slate-300 rounded w-20 text-right"
                          />
                        ) : (
                          `$${rate.toFixed(2)}/hr`
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{hours.toFixed(2)}h</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        ${(hours * rate).toFixed(2)}
                      </td>
                      <td className="py-3 px-6 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void saveEditEmployee(emp.id)}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                              aria-label="Save employee"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEmpId(null)}
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                              aria-label="Cancel edit"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditEmployee(emp)}
                              className="p-1 text-slate-400 hover:text-slate-800"
                              aria-label={`Edit ${emp.fullName}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteEmployee(emp)}
                              className="p-1 text-slate-400 hover:text-red-700"
                              aria-label={`Remove ${emp.fullName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Attendance Shifts */}
      {attendance.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Recorded Attendance Shifts</h2>
          </div>
          <div className="divide-y divide-slate-200">
            {attendance.slice(0, 12).map((shift) => {
              const duration = Math.max(0, (shift.clockOutMs - shift.clockInMs) / 3600000);
              return (
                <div key={shift.id} className="px-6 py-3 flex items-center justify-between gap-4 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-medium text-slate-900 truncate">{shift.employeeName}</span>
                    <span className="text-xs font-mono text-slate-500">{shift.dateLabel}</span>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="text-xs font-mono tabular-nums text-slate-700">{duration.toFixed(2)} hrs</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteShift(shift.id)}
                      className="p-1 text-slate-400 hover:text-red-700"
                      aria-label="Delete shift"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tasks */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Assigned Tasks ({filteredTasks.length})</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'todo', 'in_progress', 'done'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTaskFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    taskFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {st === 'all' ? 'All' : st.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void handleAddTask(e)} className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-center">
            <input
              type="text"
              placeholder="New task title"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className="md:col-span-2 px-3 py-1.5 text-sm border border-slate-200 rounded-md"
            />
            <select
              value={taskAssignee || employees[0]?.fullName || 'Unassigned'}
              onChange={(e) => setTaskAssignee(e.target.value)}
              className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
            >
              {employees.length === 0 ? (
                <option value="Unassigned">Unassigned</option>
              ) : (
                employees.map((em) => (
                  <option key={em.id} value={em.fullName}>
                    {em.fullName}
                  </option>
                ))
              )}
            </select>
            <div className="flex items-center gap-2">
              <select
                value={taskPlatform}
                onChange={(e) => setTaskPlatform(e.target.value)}
                className="flex-1 px-2 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
              >
                <option>Instagram</option>
                <option>Facebook</option>
                <option>YouTube</option>
                <option>TikTok</option>
                <option>LinkedIn</option>
                <option>X</option>
              </select>
              <input
                type="date"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] whitespace-nowrap"
            >
              Assign Task
            </button>
          </form>
        </div>

        {filteredTasks.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No tasks in this view.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredTasks.map((t) => (
              <div key={t.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">{t.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t.employeeName} · {t.platformLabel} · Due <span className="font-mono">{t.dueDate}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={t.status}
                    onChange={(e) =>
                      void updateDocInOrg(
                        org.id,
                        'hrmTasks',
                        t.id,
                        { status: e.target.value as TaskStatus },
                        false,
                      )
                        .then(() => onNotify('Task status updated.'))
                        .catch((err) => onNotify(err instanceof Error ? err.message : 'Update failed.', 'err'))
                    }
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="todo">To do</option>
                    <option value="in_progress">In progress</option>
                    <option value="done">Done</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTask(t.id)}
                    className="p-1 text-slate-400 hover:text-red-700"
                    aria-label="Delete task"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
