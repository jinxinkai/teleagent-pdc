<template>
  <div class="min-h-screen">
    <RouterView v-slot="{ Component }">
      <Transition name="fade" mode="out-in">
        <component :is="Component" />
      </Transition>
    </RouterView>
    <ToastHost />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import ToastHost from '@/components/ToastHost.vue';
import { useSession } from '@/stores/session';

const router = useRouter();
const session = useSession();

function onUnauthorized(): void {
  if (!session.state.authenticated) return;
  session.state.authenticated = false;
  if (router.currentRoute.value.name !== 'login') {
    void router.replace({
      name: 'login',
      query: { redirect: router.currentRoute.value.fullPath },
    });
  }
}

onMounted(() => window.addEventListener('ta:unauthorized', onUnauthorized));
onBeforeUnmount(() => window.removeEventListener('ta:unauthorized', onUnauthorized));
</script>
