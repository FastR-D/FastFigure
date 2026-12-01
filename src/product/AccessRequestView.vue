<script setup lang="ts">
import {onMounted,ref} from 'vue'
import { Alert, Card, CardBody, CardFooter, CardHeader, EmptyState, Field, Form, Heading, Main, Select, TextArea, Button, Skeleton, Text } from '@fastrd/ui-vue'
import ActionLink from '../components/ui/ActionLink.vue'
import './portal.css'
import {productAPI,mutation,ProductAPIError,type ProjectAccess,type ProductUser} from './api'
import {activeUser} from './context'
const props=defineProps<{projectId:string}>()
const access=ref<ProjectAccess|null>(null),role=ref('viewer'),message=ref(''),error=ref(''),sent=ref(false),busy=ref(false),login=ref(false)
const loading = ref(true)
const loginURL = '/api/auth/fastcas/login?returnTo=' + encodeURIComponent(location.pathname + location.search)
const roles = [{ value: 'viewer', label: '查看者' }, { value: 'commenter', label: '评论者' }, { value: 'editor', label: '编辑者' }, { value: 'maintainer', label: '维护者' }]
async function load(){try{activeUser.value=await productAPI<ProductUser>('/api/session');access.value=await productAPI<ProjectAccess>(`/api/projects/${encodeURIComponent(props.projectId)}/access`)}catch(e){login.value=e instanceof ProductAPIError&&e.status===401;if (!login.value) error.value=(e as Error).message}finally{loading.value=false}}
async function request(){busy.value=true;try{await productAPI(`/api/projects/${encodeURIComponent(props.projectId)}/access-requests`,mutation('POST',{requestedRole:role.value,message:message.value}));sent.value=true;error.value=''}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
onMounted(load)
</script>

<template>
  <Main class="product-request-page">
    <Card class="product-request-card">
      <CardHeader><Heading as="h1">申请项目访问权限</Heading><Text v-if="access?.projectName">{{ access.projectName }}</Text></CardHeader>
      <CardBody>
        <Skeleton v-if="loading" role="status" aria-label="正在加载项目" />
        <Alert v-if="error" tone="danger">{{ error }}</Alert>
        <ActionLink v-if="login" variant="primary" :href="loginURL">通过 FastCAS 登录</ActionLink>
        <ActionLink v-else-if="access?.hasAccess" variant="primary" :href="'/workspace?project=' + encodeURIComponent(projectId)">进入项目</ActionLink>
        <Alert v-else-if="sent" tone="success" role="status">申请已提交，请等待项目管理员审批。</Alert>
        <Form v-else-if="access?.canRequestAccess" class="product-request-form" @submit.prevent="request">
          <Field>申请角色<Select :value="role" :options="roles" aria-label="申请角色" @change="role = $event" /></Field>
          <Field>附言<TextArea v-model="message" maxlength="2000" rows="3" /></Field>
          <Button type="submit" variant="primary" :disabled="busy">提交申请</Button>
        </Form>
        <EmptyState v-else-if="access" title="此项目暂不接受访问申请" />
      </CardBody>
      <CardFooter><ActionLink href="/panel" variant="quiet">返回项目面板</ActionLink></CardFooter>
    </Card>
  </Main>
</template>
