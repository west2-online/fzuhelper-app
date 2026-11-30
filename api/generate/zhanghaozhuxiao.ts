/* eslint-disable */
// @ts-ignore
import * as API from './types';
import request from '../axios';

/** 提交账号注销申请 在 Authorization 请求头中传入 Access Token 原文。服务端从令牌读取本人学号，无需请求体。已有待处理申请时沿用申请 ID 和首次申请时间，从最近提交重新起算 168 小时，即使原冷静期已满。已有申请均已撤销或完成时创建新记录。客户端在申请成功后退出登录。截止前重新登录成功（含自动重登）会撤销申请，普通鉴权和令牌续签不会撤销。 POST /api/v1/user/account-deletion-requests https://app.apifox.com/web/project/3275694/apis/api-542979934-run */
export async function postApiV1UserAccountDeletionRequests(options?: {
  [key: string]: unknown;
}) {
  return request<{
    code: string;
    message: string;
    data?: { id?: number; status?: 'pending'; cooldown_ends_at?: number };
  }>('/api/v1/user/account-deletion-requests', {
    method: 'POST',
    ...(options || {}),
  });
}
