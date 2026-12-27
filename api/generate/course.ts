/* eslint-disable */
// @ts-ignore
import * as API from './types';
import request from '../axios';

/** 订阅日历 由手机端的日历 app 调用 GET /api/v1/course/calendar/subscribe https://apifox.com/web/project/3275694/apis/api-273160714-run */
export async function getApiV1CourseCalendarSubscribe(
  // 叠加生成的Param类型 (非body参数openapi默认没有生成对象)
  params: API.getApiV1CourseCalendarSubscribeParams,
  options?: { [key: string]: unknown }
) {
  return request<Record<string, unknown>>('/api/v1/course/calendar/subscribe', {
    method: 'GET',
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 更新或新增自定义课程 PUT /api/v1/course/custom https://apifox.com/web/project/3275694/apis/api-502781822-run */
export async function putApiV1CourseCustom(
  body: {
    term: string;
    course: {
      name: string;
      location: string;
      startClass: number;
      endClass: number;
      startWeek: number;
      endWeek: number;
      weekday: number;
      double: boolean;
      single: boolean;
      color?: string;
      teacher?: string;
      remark?: string;
      id?: string;
    };
  },
  options?: { [key: string]: unknown }
) {
  return request<{
    code: string;
    message: string;
    data: { base: { code: number; msg: string }; course_id: string };
  }>('/api/v1/course/custom', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    data: body,
    ...(options || {}),
  });
}

/** 删除自定义课程 DELETE /api/v1/course/custom https://apifox.com/web/project/3275694/apis/api-502782017-run */
export async function deleteApiV1CourseCustom(
  // 叠加生成的Param类型 (非body参数openapi默认没有生成对象)
  params: API.deleteApiV1CourseCustomParams,
  options?: { [key: string]: unknown }
) {
  return request<{ code: string; message: string }>('/api/v1/course/custom', {
    method: 'DELETE',
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 获取 Locate Date GET /api/v1/course/date https://apifox.com/web/project/3275694/apis/api-264078491-run */
export async function getApiV1CourseDate(options?: { [key: string]: unknown }) {
  return request<{
    code: string;
    message: string;
    data: { week: string; year: string; term: string; date: string };
  }>('/api/v1/course/date', {
    method: 'GET',
    ...(options || {}),
  });
}

/** 获取日历 Token Header 里面的 id 应该是学号而非 jwc url 的 id对于本科生就是正常的学号研究生是需要有前导零的 GET /api/v1/jwch/course/calendar/token https://apifox.com/web/project/3275694/apis/api-260933216-run */
export async function getApiV1JwchCourseCalendarToken(options?: {
  [key: string]: unknown;
}) {
  return request<{ code: string; message: string; data: string }>(
    '/api/v1/jwch/course/calendar/token',
    {
      method: 'GET',
      ...(options || {}),
    }
  );
}

/** 指定学期课表 数据源：我的选课 GET /api/v1/jwch/course/list https://apifox.com/web/project/3275694/apis/api-109631154-run */
export async function getApiV1JwchCourseList(
  // 叠加生成的Param类型 (非body参数openapi默认没有生成对象)
  params: API.getApiV1JwchCourseListParams,
  options?: { [key: string]: unknown }
) {
  return request<{
    code: string;
    message: string;
    data: {
      name: string;
      teacher: string;
      scheduleRules: {
        location: string;
        startClass: number;
        endClass: number;
        startWeek: number;
        endWeek: number;
        weekday: number;
        single: boolean;
        double: boolean;
        adjust: boolean;
      }[];
      remark: string;
      lessonplan: string;
      syllabus: string;
      rawScheduleRules: string;
      rawAdjust: string;
      examType: string;
    }[];
  }>('/api/v1/jwch/course/list', {
    method: 'GET',
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 就读学期列表 GET /api/v1/jwch/term/list https://apifox.com/web/project/3275694/apis/api-257606812-run */
export async function getApiV1JwchTermList(options?: {
  [key: string]: unknown;
}) {
  return request<{ code: string; message: string; data: string[] }>(
    '/api/v1/jwch/term/list',
    {
      method: 'GET',
      ...(options || {}),
    }
  );
}

/** 指定学期课表  v2 数据源：我的选课、自定义课表 GET /api/v2/jwch/course/list https://app.apifox.com/web/project/3275694/apis/api-503276418-run */
export async function getApiV2JwchCourseList(
  // 叠加生成的Param类型 (非body参数openapi默认没有生成对象)
  params: API.getApiV2JwchCourseListParams,
  options?: { [key: string]: unknown }
) {
  return request<{
    code: string;
    message: string;
    data: {
      courses: {
        name: string;
        teacher: string;
        scheduleRules: {
          location: string;
          startClass: number;
          endClass: number;
          startWeek: number;
          endWeek: number;
          weekday: number;
          single: boolean;
          double: boolean;
          adjust: boolean;
        }[];
        adjustRules: string[];
        remark: string;
        lessonplan: string;
        syllabus: string;
        rawScheduleRules: string;
        rawAdjust: string;
        examType: string;
        electiveType: string;
      }[];
      custom_courses: {
        id: string;
        name: string;
        teacher?: string;
        location?: string;
        startClass: number;
        endClass: number;
        startWeek: number;
        endWeek: number;
        weekday: number;
        single: boolean;
        double: boolean;
        color: string;
        remark?: string;
      }[];
      exams: {
        name: string;
        credit: string;
        teacher: string;
        location: string;
        time: string;
        date: string;
      }[];
    };
  }>('/api/v2/jwch/course/list', {
    method: 'GET',
    params: {
      ...params,
    },
    ...(options || {}),
  });
}
