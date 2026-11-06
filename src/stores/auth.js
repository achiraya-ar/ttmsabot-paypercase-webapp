import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '../lib/supabase'

const PROFILE_COLUMNS =
  'id, username, full_name, role, email, can_access_paypercase'

function translateAuthError(message) {
  if (message === 'Invalid login credentials') {
    return 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'
  }
  if (message.includes('Email not confirmed')) {
    return 'อีเมลนี้ยังไม่ได้รับการยืนยัน กรุณาติดต่อผู้ดูแลระบบ'
  }
  if (message.includes('Too many requests')) {
    return 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่'
  }
  return message
}

export const useAuthStore = defineStore('auth', () => {
  const profile = ref(null)
  const initialized = ref(false)
  const isLoading = ref(false)

  const isAuthenticated = computed(() => !!profile.value)
  const displayName = computed(() => profile.value?.full_name ?? '')

  async function findProfileByUsername(username) {
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('username', username.trim())
      .maybeSingle()

    if (error) throw error
    return data
  }

  async function login(username, password) {
    isLoading.value = true
    try {
      const profileData = await findProfileByUsername(username)
      if (!profileData) {
        throw new Error('ไม่พบชื่อผู้ใช้นี้ในระบบ')
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: profileData.email,
        password,
      })

      if (error) throw new Error(translateAuthError(error.message))
      if (!data.user) throw new Error('ไม่สามารถเข้าสู่ระบบได้')

      if (!profileData.can_access_paypercase) {
        await supabase.auth.signOut().catch(() => undefined)
        throw new Error('บัญชีนี้ไม่มีสิทธิ์เข้าถึงระบบค่าตอบแทน')
      }

      profile.value = profileData
      initialized.value = true
    } finally {
      isLoading.value = false
    }
  }

  async function restore() {
    if (initialized.value) return

    isLoading.value = true
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()

      if (!session) {
        profile.value = null
        return
      }

      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_COLUMNS)
        .eq('id', session.user.id)
        .maybeSingle()

      if (error) throw error

      if (!data?.can_access_paypercase) {
        await supabase.auth.signOut().catch(() => undefined)
        profile.value = null
        return
      }

      profile.value = data
    } catch (err) {
      console.error('Cannot restore PayPerCase session:', err)
      await supabase.auth.signOut().catch(() => undefined)
      profile.value = null
    } finally {
      initialized.value = true
      isLoading.value = false
    }
  }

  async function logout() {
    try {
      await supabase.auth.signOut()
    } catch (err) {
      console.error('Cannot sign out:', err)
    } finally {
      profile.value = null
    }
  }

  return {
    profile,
    initialized,
    isLoading,
    isAuthenticated,
    displayName,
    login,
    restore,
    logout,
  }
})
