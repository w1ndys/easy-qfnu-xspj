<script setup lang="ts">
const themeVars = {
  primaryColor: "#8b5a2b",
  buttonPrimaryBackground: "#8b5a2b",
  buttonPrimaryBorderColor: "#8b5a2b",
  navBarIconColor: "#8b5a2b",
  navBarTextColor: "#8b5a2b",
  radioCheckedIconColor: "#8b5a2b",
};
</script>

<template>
  <van-config-provider :theme-vars="themeVars" theme-vars-scope="global">
    <router-view />
  </van-config-provider>
</template>
