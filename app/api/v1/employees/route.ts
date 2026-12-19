import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';
import { formValueToFlag } from '@/lib/payroll/applicability';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const id = searchParams.get('id');
    const employeeRepo = new EmployeeRepository();

    if (searchParams.get('nextCode') === 'true') {
      const targetClientId = searchParams.get('clientId') || undefined;
      if (targetClientId && targetClientId !== 'all') {
        requireClientAccess(user, targetClientId);
      } else {
        resolveAuthorizedClientIds(user);
      }
      return NextResponse.json({
        ok: true,
        nextCode: await employeeRepo.generateNextCode(targetClientId),
      });
    }

    if (searchParams.get('codesOnly') === 'true') {
      const authorizedIds = resolveAuthorizedClientIds(user);
      const identities = await employeeRepo.listEmployeeIdentities(authorizedIds ?? undefined);
      return NextResponse.json({
        ok: true,
        employeeCodes: identities.map((e) => e.employee_code),
        identities,
      });
    }

    if (id) {
      const emp = await employeeRepo.findById(id);
      if (!emp) {
        return NextResponse.json({ ok: false, error: 'Employee not found' }, { status: 404 });
      }
      if (emp.current_client_id) {
        requireClientAccess(user, emp.current_client_id);
      }
      return NextResponse.json({
        ok: true,
        employee: emp,
        employees: [emp],
        total: 1,
      });
    }

    const clientId = searchParams.get('clientId') || searchParams.get('client_id') || undefined;
    const statusParam = searchParams.get('status');
    const status = statusParam && statusParam !== 'all' ? statusParam : undefined;
    const search = searchParams.get('search') || undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 100;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;
    const fields = searchParams.get('fields') === 'summary' ? 'summary' : 'full';
    const sortBy = searchParams.get('sortBy') === 'recent' ? 'recent' : 'code';

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const scopedClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId === 'all' ? undefined : clientId;

    const result = await employeeRepo.list({
      clientId: scopedClientId,
      allowedClientIds: authorizedIds ?? undefined,
      status,
      search,
      limit,
      offset,
      fields,
      sortBy,
    });

    return NextResponse.json({
      ok: true,
      employees: result.employees,
      total: result.total,
      limit,
      offset,
      hasMore: offset + result.employees.length < result.total,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();

    const employee_code = (body.employee_code || body.employeeCode || '').trim();
    const old_code = body.old_code || body.oldCode || null;
    let current_client_id = body.current_client_id || body.currentClientId || null;
    const name = (body.name || '').trim();
    const gender = body.gender || '';
    const date_of_birth = body.date_of_birth || body.dateOfBirth || null;
    const date_of_joining = body.date_of_joining || body.dateOfJoining || '';
    const father_name = body.father_name || body.fatherName || null;
    const husband_name = body.husband_name || body.husbandName || null;
    const designation = (body.designation || '').trim();
    const department = (body.department || '').trim();
    const work_location = body.work_location || body.workLocation || null;
    const mobile = (body.mobile || '').trim();
    const email = body.email || null;
    const pan = body.pan || null;
    const aadhar_card = body.aadhar_card || body.aadharCard || null;
    const blood_group = body.blood_group || body.bloodGroup || null;
    const bank_account_no = body.bank_account_no || body.bankAccountNo || null;
    const ifsc_code = body.ifsc_code || body.ifscCode || null;
    const bank_name = body.bank_name || body.bankName || null;
    const esi_number = body.esi_number || body.esiNumber || body.esiNo || null;
    const uan = body.uan || body.uanNo || null;
    const pf_number = body.pf_number || body.pfNo || null;
    const pf_applicable =
      body.pf_applicable !== undefined || body.pfApplicable !== undefined
        ? formValueToFlag(body.pf_applicable ?? body.pfApplicable)
        : null;
    const esi_applicable =
      body.esi_applicable !== undefined || body.esiApplicable !== undefined
        ? formValueToFlag(body.esi_applicable ?? body.esiApplicable)
        : null;
    const present_address = body.present_address || body.presentAddress || body.address || null;
    const permanent_address = body.permanent_address || body.permanentAddress || null;
    const qualification = body.qualification || null;
    const reporting_head = body.reporting_head || body.reportingHead || null;
    const status = body.status || 'active';
    const actual_gross_salary_paise =
      body.actual_gross_salary_paise !== undefined
        ? Number(body.actual_gross_salary_paise)
        : body.actualGrossSalary
        ? Math.round(Number(body.actualGrossSalary) * 100)
        : 0;
    const notice_given_date = body.notice_given_date || body.noticeGivenDate || null;
    const spot_resignation_date = body.spot_resignation_date || body.spotResignationDate || null;
    const relieving_date = body.relieving_date || body.relievingDate || null;
    const reason_for_leaving = body.reason_for_leaving || body.reasonForLeaving || null;
    const remarks = body.remarks || null;

    if (!name || !date_of_joining || !designation || !department || !mobile) {
      return NextResponse.json(
        { ok: false, error: 'Name, Date of Joining, Designation, Department, and Mobile are required' },
        { status: 400 }
      );
    }

    if (!current_client_id) {
      return NextResponse.json(
        { ok: false, error: 'Client Company is required. Please select a valid client company.' },
        { status: 400 }
      );
    }

    const clientRepo = new ClientRepository();
    const targetClient = await clientRepo.findById(current_client_id);
    if (!targetClient) {
      return NextResponse.json(
        { ok: false, error: `Selected Client Company (${current_client_id}) was not found.` },
        { status: 400 }
      );
    }

    requireClientAccess(user, current_client_id);

    const employeeRepo = new EmployeeRepository();

    if (employee_code) {
      const existing = await employeeRepo.findByCode(employee_code);
      if (existing) {
        return NextResponse.json(
          { ok: false, error: `Employee ID '${employee_code}' is already registered` },
          { status: 409 }
        );
      }
    }

    const created = await employeeRepo.create({
      employee_code: employee_code || undefined,
      old_code,
      current_client_id,
      name,
      gender,
      date_of_birth,
      date_of_joining,
      father_name,
      husband_name,
      designation,
      department,
      work_location,
      mobile,
      email,
      pan,
      aadhar_card,
      blood_group,
      bank_account_no,
      ifsc_code,
      bank_name,
      esi_number,
      uan,
      pf_number,
      pf_applicable,
      esi_applicable,
      present_address,
      permanent_address,
      qualification,
      reporting_head,
      status,
      actual_gross_salary_paise,
      notice_given_date,
      spot_resignation_date,
      relieving_date,
      reason_for_leaving,
      remarks,
    });

    return NextResponse.json({ ok: true, employee: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const id = body.id;
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Employee ID is required for update.' }, { status: 400 });
    }

    const employeeRepo = new EmployeeRepository();
    const existing = await employeeRepo.findById(id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Employee not found.' }, { status: 404 });
    }
    if (existing.current_client_id) {
      requireClientAccess(user, existing.current_client_id);
    }

    if (existing.current_client_id) {
      requireClientAccess(user, existing.current_client_id);
    }
    const current_client_id = body.current_client_id || body.currentClientId || existing.current_client_id;
    if (current_client_id && current_client_id !== existing.current_client_id) {
      requireClientAccess(user, current_client_id);
    }

    // Map camelCase to snake_case
    const updatePayload: Record<string, any> = {
      ...(body.employee_code || body.employeeCode ? { employee_code: (body.employee_code || body.employeeCode).trim() } : {}),
      ...(body.old_code !== undefined || body.oldCode !== undefined ? { old_code: body.old_code ?? body.oldCode } : {}),
      ...(current_client_id ? { current_client_id } : {}),
      ...(body.name ? { name: body.name.trim() } : {}),
      ...(body.gender !== undefined ? { gender: body.gender } : {}),
      ...(body.date_of_birth !== undefined || body.dateOfBirth !== undefined ? { date_of_birth: body.date_of_birth ?? body.dateOfBirth } : {}),
      ...(body.date_of_joining || body.dateOfJoining ? { date_of_joining: body.date_of_joining || body.dateOfJoining } : {}),
      ...(body.father_name !== undefined || body.fatherName !== undefined ? { father_name: body.father_name ?? body.fatherName } : {}),
      ...(body.husband_name !== undefined || body.husbandName !== undefined ? { husband_name: body.husband_name ?? body.husbandName } : {}),
      ...(body.designation ? { designation: body.designation.trim() } : {}),
      ...(body.department ? { department: body.department.trim() } : {}),
      ...(body.work_location !== undefined || body.workLocation !== undefined ? { work_location: body.work_location ?? body.workLocation } : {}),
      ...(body.mobile ? { mobile: body.mobile.trim() } : {}),
      ...(body.email !== undefined ? { email: body.email } : {}),
      ...(body.pan !== undefined ? { pan: body.pan } : {}),
      ...(body.aadhar_card !== undefined || body.aadharCard !== undefined ? { aadhar_card: body.aadhar_card ?? body.aadharCard } : {}),
      ...(body.blood_group !== undefined || body.bloodGroup !== undefined ? { blood_group: body.blood_group ?? body.bloodGroup } : {}),
      ...(body.bank_account_no !== undefined || body.bankAccountNo !== undefined ? { bank_account_no: body.bank_account_no ?? body.bankAccountNo } : {}),
      ...(body.ifsc_code !== undefined || body.ifscCode !== undefined ? { ifsc_code: body.ifsc_code ?? body.ifscCode } : {}),
      ...(body.bank_name !== undefined || body.bankName !== undefined ? { bank_name: body.bank_name ?? body.bankName } : {}),
      ...(body.esi_number !== undefined || body.esiNumber !== undefined || body.esiNo !== undefined ? { esi_number: body.esi_number ?? body.esiNumber ?? body.esiNo } : {}),
      ...(body.uan !== undefined || body.uanNo !== undefined ? { uan: body.uan ?? body.uanNo } : {}),
      ...(body.pf_number !== undefined || body.pfNo !== undefined ? { pf_number: body.pf_number ?? body.pfNo } : {}),
      ...(body.pf_applicable !== undefined || body.pfApplicable !== undefined
        ? { pf_applicable: formValueToFlag(body.pf_applicable ?? body.pfApplicable) }
        : {}),
      ...(body.esi_applicable !== undefined || body.esiApplicable !== undefined
        ? { esi_applicable: formValueToFlag(body.esi_applicable ?? body.esiApplicable) }
        : {}),
      ...(body.present_address !== undefined || body.presentAddress !== undefined ? { present_address: body.present_address ?? body.presentAddress } : {}),
      ...(body.permanent_address !== undefined || body.permanentAddress !== undefined ? { permanent_address: body.permanent_address ?? body.permanentAddress } : {}),
      ...(body.qualification !== undefined ? { qualification: body.qualification } : {}),
      ...(body.reporting_head !== undefined || body.reportingHead !== undefined ? { reporting_head: body.reporting_head ?? body.reportingHead } : {}),
      ...(body.status ? { status: body.status } : {}),
      ...(body.actual_gross_salary_paise !== undefined ? { actual_gross_salary_paise: Number(body.actual_gross_salary_paise) } : body.actualGrossSalary ? { actual_gross_salary_paise: Math.round(Number(body.actualGrossSalary) * 100) } : {}),
      ...(body.notice_given_date !== undefined || body.noticeGivenDate !== undefined ? { notice_given_date: body.notice_given_date ?? body.noticeGivenDate } : {}),
      ...(body.spot_resignation_date !== undefined || body.spotResignationDate !== undefined ? { spot_resignation_date: body.spot_resignation_date ?? body.spotResignationDate } : {}),
      ...(body.relieving_date !== undefined || body.relievingDate !== undefined ? { relieving_date: body.relieving_date ?? body.relievingDate } : {}),
      ...(body.reason_for_leaving !== undefined || body.reasonForLeaving !== undefined ? { reason_for_leaving: body.reason_for_leaving ?? body.reasonForLeaving } : {}),
      ...(body.remarks !== undefined ? { remarks: body.remarks } : {}),
    };

    const updated = await employeeRepo.update(id, updatePayload);
    return NextResponse.json({ ok: true, employee: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json({ ok: false, error: 'Employee ID and new status are required.' }, { status: 400 });
    }

    const employeeRepo = new EmployeeRepository();
    const existing = await employeeRepo.findById(id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Employee not found.' }, { status: 404 });
    }
    if (existing.current_client_id) {
      requireClientAccess(user, existing.current_client_id);
    }

    const updated = await employeeRepo.update(id, { status });
    return NextResponse.json({ ok: true, employee: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
